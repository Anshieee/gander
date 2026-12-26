#!/bin/sh
# start.sh <libraries> <input> <peers> <name> <program> <count> [variables] [arguments]: runs a program in QEMU.
#   <peers>: who talks with the program through the network, one in each line. `serve 80 file` answers each connection to
#            the port with the file, and `send 80 file` connects to it, sends the file, and writes the answer to the output.
#   <name>: what the program sees as its own name.
#   <count>: how many variables such as A=1 its environment gets.
# stdin and stdout are the connection for the debugger, and what the program writes goes to stderr.
# SIGINT stops the program, which stays under the debugger.
libraries=$1 input=$2 peers=$3 name=$4 program=$5 count=$6
shift 6
folder=$(mktemp -d)
trap 'kill -KILL $screen $talking 2>/dev/null; rm -rf "$folder"' EXIT
# Waits until $1 is there, while the process $2 lives.
wait_for() {
  while [ ! -e "$1" ]; do
    kill -0 "$2" 2>/dev/null || exit 1
    sleep 0.01
  done
}
run=$program
if [ ! -x "$program" ]; then # a file that came from the network often has no permission to run
  run=$folder/program
  cp "$program" "$run" && chmod +x "$run" || exit 1
fi
# The words of QEMU: `-E A=1` for each variable, the program, and its arguments. Each word goes from the start to the end.
left=$#
while [ "$count" -gt 0 ]; do
  set -- "$@" -E "$1"
  shift
  count=$((count - 1)) left=$((left - 1))
done
set -- "$@" "$run"
while [ $left -gt 0 ]; do
  set -- "$@" "$1"
  shift
  left=$((left - 1))
done
exec 3<&0 # a command in the background gets no input, unless it says so
# Each peer keeps its side open until the program closes the connection, because some programs leave when the other side ends.
relay=$(command -v gander-relay)
talking='' answers=''
while read -r kind port file; do
  [ -n "$kind" ] || continue
  cp "$file" "$folder/$kind$port" || exit 1
  if [ "$kind" = serve ]; then
    socat -t 1000000 "TCP-LISTEN:$port,bind=127.0.0.1,reuseaddr,fork" "OPEN:$folder/$kind$port,rdonly!!OPEN:/dev/null" 3<&- &
  elif [ -n "$relay" ]; then # it looks at the file to know that the program answered, or that the connection ended
    answer=$folder/answer$port
    answers="$answers $answer"
    { socat -t 1000000 "OPEN:$folder/$kind$port,rdonly!!STDOUT" "TCP:127.0.0.1:$port,retry=1000000,interval=0.05,shut-none" 2>/dev/null | tee "$answer" >&2; echo >>"$answer"; } 3<&- &
  else
    socat -t 1000000 "OPEN:$folder/$kind$port,rdonly!!STDOUT" "TCP:127.0.0.1:$port,retry=1000000,interval=0.05,shut-none" 3<&- >&2 2>/dev/null &
  fi
  talking="$talking $!"
done <<END
$peers
END
# The program always gets the same random numbers, so two runs are the same. The shell would make it ignore signals.
set -- -L "$libraries" -seed 1 -0 "$name" -g "$folder/gdb" "$@"
[ -z "$answers" ] || export GANDER_ANSWERS="$answers"
if [ -n "$relay" ]; then # our own QEMU, where each process that the program makes has a connection too
  exec gander-relay "$folder" env --default-signal qemu-x86_64 -U GANDER_PROCESSES -U GANDER_RECORD "$@" 5<"$input" 3<&-
fi
# With a terminal, a program writes each line at once. With a pipe it keeps them, and a crash loses them.
socat -u "PTY,link=$folder/screen,raw,echo=0,wait-slave,pty-interval=0.01" STDERR 3<&- &
screen=$!
wait_for "$folder/screen" $screen
exec 4>"$folder/screen" # the screen ends when nobody has it open
env --default-signal qemu-x86_64 "$@" <"$input" >&4 2>&1 3<&- 4>&- &
qemu=$!
# QEMU only looks at the connection while the program does not run. It always takes this signal itself.
trap 'kill -TRAP $qemu' INT
wait_for "$folder/gdb" $qemu
socat - "UNIX:$folder/gdb" <&3 4>&- &
connection=$!
while kill -0 $connection 2>/dev/null; do wait $connection; done # a signal ends one wait
kill -KILL $qemu 2>/dev/null
wait $qemu 2>/dev/null
# shellcheck disable=SC2016 # a packet of GDB, not a variable
[ $? = 137 ] && printf '$X09#c1' 2>/dev/null # SIGKILL also ends QEMU, which cannot tell the debugger
# shellcheck disable=SC2086 # one word for each process
kill -KILL $talking 2>/dev/null
exec 4>&-
wait $screen 2>/dev/null

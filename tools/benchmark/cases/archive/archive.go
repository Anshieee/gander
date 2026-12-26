// Packs a file into a format that nobody wrote down. Usage: archive <input> <output>
package main

import (
	"encoding/binary"
	"fmt"
	"os"
	"strconv"
)

// Set by the linker, so each build has its own format.
var seedText = "1512555497"

type bitWriter struct {
	bytes []byte
	hold  uint32
	count uint
}

func (w *bitWriter) put(value uint32, bits uint) {
	for i := uint(0); i < bits; i++ {
		w.hold = w.hold<<1 | value>>i&1
		w.count++
		if w.count == 8 {
			w.bytes = append(w.bytes, byte(w.hold))
			w.hold, w.count = 0, 0
		}
	}
}

// A number of any size: groups of 3 bits, each one after a bit that says if there are more.
func (w *bitWriter) number(value uint32) {
	for value >= 8 {
		w.put(1, 1)
		w.put(value&7, 3)
		value = value>>3 - 1
	}
	w.put(0, 1)
	w.put(value, 3)
}

// The letters that came last have the small numbers.
type ranks struct{ order [256]byte }

func (r *ranks) take(letter byte) uint32 {
	at := 0
	for r.order[at] != letter {
		at++
	}
	to := at / 2
	copy(r.order[to+1:at+1], r.order[to:at])
	r.order[to] = letter
	return uint32(at)
}

func longest(data []byte, at int, last map[uint32]int) (int, int) {
	if at+4 > len(data) {
		return 0, 0
	}
	key := binary.LittleEndian.Uint32(data[at:])
	from, known := last[key]
	last[key] = at
	if !known || at-from > 0x3fff {
		return 0, 0
	}
	size := 0
	for at+size < len(data) && size < 300 && data[from+size] == data[at+size] {
		size++
	}
	return size, at - from
}

func pack(data []byte, seed uint32) []byte {
	var letters ranks
	for i := range letters.order {
		letters.order[i] = byte(i*int(seed|1) + int(seed>>8))
	}
	w := &bitWriter{}
	last := map[uint32]int{}
	before := 1
	for at := 0; at < len(data); {
		size, back := longest(data, at, last)
		switch {
		case size >= 4 && back == before:
			w.put(3, 2)
			w.number(uint32(size - 4))
			at += size
		case size >= 5:
			w.put(1, 2)
			w.number(uint32(size - 5))
			w.number(uint32(back - 1))
			before = back
			at += size
		default:
			w.put(0, 1)
			w.number(letters.take(data[at]))
			at++
		}
	}
	for w.count != 0 {
		w.put(0, 1)
	}
	return w.bytes
}

func main() {
	if len(os.Args) != 3 {
		fmt.Fprintln(os.Stderr, "usage: archive <input> <output>")
		os.Exit(2)
	}
	number, _ := strconv.ParseUint(seedText, 10, 32)
	seed := uint32(number)
	data, err := os.ReadFile(os.Args[1])
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	sum := seed
	for _, letter := range data {
		sum = (sum^uint32(letter))*0x01000193 + sum>>27
	}
	body := pack(data, seed)
	state := sum ^ uint32(len(data))*0x9e3779b9 | 1
	for i := range body {
		state ^= state << 13
		state ^= state >> 17
		state ^= state << 5
		body[i] ^= byte(state >> 11)
	}
	out := binary.BigEndian.AppendUint32([]byte("GAR\x02"), uint32(len(data))^seed)
	out = binary.LittleEndian.AppendUint32(out, sum)
	if err := os.WriteFile(os.Args[2], append(out, body...), 0o644); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

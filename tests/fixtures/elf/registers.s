# Two versions of a library where only registers are others. In some functions that is the same code, and in some it is not.
#   mk() { clang --target=x86_64-linux-gnu -c $2 -o registers.o registers.s && ld.lld -shared -s -o $1 registers.o; rm registers.o; }
#   mk registers-old.so; mk registers-new.so -Wa,-defsym,NEW=1
.intel_syntax noprefix
.macro start name
.globl \name
.type \name, @function
\name:
.endm
.macro pick old, new
.ifdef NEW
  \new
.else
  \old
.endif
.endm

# The same: the value is in r13 and not in r12, in all the lines that use it, also after the loop and the call.
start renamed
  push rbx
  push r12
  push r13
  mov ebx, 11
  pick "mov r12d, edi", "mov r13d, edi"
1: imul ebx, ebx, 7
  pick "add ebx, r12d", "add ebx, r13d"
  mov edi, ebx
  call ext@PLT
  pick "cmp ebx, r12d", "cmp ebx, r13d"
  jl 1b
  pick "lea eax, [r12 + 5]", "lea eax, [r13 + 5]"
  pop r13
  pop r12
  pop rbx
  ret
.size renamed, . - renamed

# Not the same: it compares with the other variable.
start other_variable
  push rbx
  push r12
  push r13
  mov r12d, edi
  mov r13d, esi
  mov ebx, 12
  imul ebx, edi, 21
  pick "cmp ebx, r12d", "cmp ebx, r13d"
  jl 1f
  imul ebx, ebx, 22
1: lea eax, [rbx + r12]
  sub eax, r13d
  pop r13
  pop r12
  pop rbx
  ret
.size other_variable, . - other_variable

# Not the same: only one of the two paths puts the value in the other register.
start one_path
  push rbx
  push r12
  push r13
  mov r13d, 31
  xor r12d, r12d
  cmp edi, 32
  jne 1f
  pick "lea r12d, [rsi + 33]", "lea r13d, [rsi + 33]"
  jmp 2f
1: lea r12d, [rdx + 34]
2: lea eax, [r12 + 35]
  xor eax, 36
  pop r13
  pop r12
  pop rbx
  ret
.size one_path, . - one_path

# Not the same: the call gets the number as another parameter.
start parameter
  push rbx
  mov ebx, edi
  imul ebx, ebx, 41
  mov edi, 42
  mov esi, 43
  pick "mov edi, ebx", "mov esi, ebx"
  call ext@PLT
  lea eax, [rbx + 44]
  pop rbx
  ret
.size parameter, . - parameter

# Not the same: it gives back another register.
start result
  mov eax, 51
  mov ecx, 52
  imul edx, edi, 53
  pick "lea eax, [rdx + 54]", "lea ecx, [rdx + 54]"
  xor edx, 55
  mov dword ptr [rsi], edx
  ret
.size result, . - result

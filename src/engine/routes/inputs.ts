/** The functions of other libraries that bring data from outside the program. */
export const INPUTS: ReadonlySet<string> = new Set([
  // Network
  "recv", "recvfrom", "recvmsg", "recvmmsg", "__recv_chk", "__recvfrom_chk", "SSL_read", "SSL_read_ex", "BIO_read",
  // Files, and all that has a descriptor
  "read", "pread", "pread64", "readv", "preadv", "__read_chk", "__pread_chk", "__pread64_chk", "mmap", "mmap64", "readlink",
  "fread", "fread_unlocked", "__fread_chk", "fgets", "fgets_unlocked", "__fgets_chk", "gets", "fgetc", "getc", "_IO_getc", "getchar", "getline", "getdelim", "__getdelim",
  "scanf", "fscanf", "__isoc99_scanf", "__isoc99_fscanf", "__isoc23_scanf", "__isoc23_fscanf", "gzread",
  "_ZNSi4readEPcl", "_ZNSi3getEv", "_ZNSi7getlineEPcl", "_ZStrsIcSt11char_traitsIcESaIcEERSt13basic_istreamIT_T0_ES7_RNSt7__cxx1112basic_stringIS4_S5_T1_EE",
  "_ZSt7getlineIcSt11char_traitsIcESaIcEERSt13basic_istreamIT_T0_ES7_RNSt7__cxx1112basic_stringIS4_S5_T1_EE",
  // The user that starts the program
  "getenv", "secure_getenv", "__secure_getenv",
]);

# Workflows for security research

The user mostly **analyzes crashes** and **audits code by hand**, so those two come first
after the first version.

1. **Crashes.** Open a crash log or a core dump and go to the instruction that failed. Each
   frame of the stack is a location in the project, even when it is in another image.
2. **Auditing by hand.** Show how to reach a function from an input such as `recv`, also
   between images.
   Functions have **review marks**, so the user knows what is left to read. An agent can
   leave marks too, and its marks look different. The list of functions can be filtered:

   ```
   parse_header   reviewed
   parse_chunk    suspicious   "len is not checked before memcpy"
   read_index
   ```

3. **Patches.** Compare two versions of a binary, show the functions that changed, and move
   the user's names to the new version.
4. **Fuzzing coverage.** Mark in the listing which code ran.

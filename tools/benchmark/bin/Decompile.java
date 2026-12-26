// Writes the C of each function of the program to a file. Ghidra runs it: see decompile.
import ghidra.app.decompiler.DecompInterface;
import ghidra.app.decompiler.DecompileResults;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.listing.Function;
import ghidra.program.model.mem.MemoryBlock;
import ghidra.program.model.symbol.Reference;
import java.io.PrintWriter;
import java.util.TreeSet;

public class Decompile extends GhidraScript {
  /** Ghidra makes no function for code that is only used through a pointer, such as main without symbols or a virtual function. A person does it with one key. */
  private void addPassedFunctions() throws Exception {
    TreeSet<Address> passed = new TreeSet<>();
    for (Reference reference : currentProgram.getReferenceManager().getReferenceIterator(currentProgram.getMinAddress())) {
      Address to = reference.getToAddress();
      MemoryBlock block = currentProgram.getMemory().getBlock(to);
      if (reference.getReferenceType().isData() && block != null && block.isExecute() && getFunctionContaining(to) == null) passed.add(to);
    }
    for (Address start : passed) {
      if (getInstructionAt(start) == null) disassemble(start);
      if (getInstructionAt(start) != null && getFunctionContaining(start) == null) createFunction(start, null);
    }
  }

  @Override
  public void run() throws Exception {
    for (int turn = 0; turn < 2; turn++) addPassedFunctions();
    analyzeChanges(currentProgram);
    DecompInterface decompiler = new DecompInterface();
    decompiler.openProgram(currentProgram);
    try (PrintWriter out = new PrintWriter(getScriptArgs()[0])) {
      for (Function function : currentProgram.getFunctionManager().getFunctions(true)) {
        DecompileResults results = decompiler.decompileFunction(function, 60, monitor);
        out.println("//// 0x" + function.getEntryPoint() + " " + function.getName(true) + " to 0x" + function.getBody().getMaxAddress());
        out.println(results.decompileCompleted() ? results.getDecompiledFunction().getC() : "// failed: " + results.getErrorMessage());
      }
    }
  }
}

import { checkFile } from "./checkFile.ts";

const [path, llvm, ...needs] = process.argv.slice(2);
console.log(JSON.stringify(await checkFile(path!, llvm!, needs)));

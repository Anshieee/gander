import { checkFile } from "./checkFile.ts";

const [path, llvm] = process.argv.slice(2);
console.log(JSON.stringify(await checkFile(path!, llvm!)));

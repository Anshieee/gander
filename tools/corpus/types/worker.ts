import { measureTypes } from "./measure.ts";

console.log(JSON.stringify(await measureTypes(process.argv[2]!)));

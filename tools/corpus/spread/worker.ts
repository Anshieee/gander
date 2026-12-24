import { measureSpread } from "./measure.ts";

console.log(JSON.stringify(await measureSpread(process.argv[2]!)));

import { measure } from "./measure.ts";

console.log(JSON.stringify(await measure(process.argv[2]!)));

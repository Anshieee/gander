import { measureStack } from "./measure.ts";

console.log(JSON.stringify(await measureStack(process.argv[2]!)));

import { measureVersions } from "./measure.ts";

const [old, oldNames, next, nextNames, ...fixed] = process.argv.slice(2);
console.log(JSON.stringify(await measureVersions({ program: old!, names: oldNames! }, { program: next!, names: nextNames! }, fixed)));

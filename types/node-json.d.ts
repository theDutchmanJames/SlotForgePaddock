// Node-side code (main process, tests, scripts) parses files straight from fs.readFileSync:
// JSON.parse(buffer). That works at run time (JSON.parse turns its argument into a string first);
// this overload says so. The result is parsed file content: untrusted data, checked by the caller.
interface JSON {
  // The reviver is lib.d.ts's own (JSON.parse(text: string, reviver?)), so both overloads take the same functions.
  parse(text: Buffer | Uint8Array, reviver?: (this: any, key: string, value: any) => any): any; // any: third-party typings; any: third-party typings; any: third-party typings; any: parsed JSON, checked by the caller
}

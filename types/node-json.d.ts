// Node-side code (main process, tests, scripts) parses files straight from fs.readFileSync:
// JSON.parse(buffer). That works at run time (JSON.parse turns its argument into a string first);
// this overload says so. The result is parsed file content: untrusted data, checked by the caller.
interface JSON {
  parse(text: Buffer | Uint8Array, reviver?: (this: any, key: string, value: any) => any): any;
}

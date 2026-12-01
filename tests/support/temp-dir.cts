'use strict';
const fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
module.exports=(prefix: string)=>{const root=path.resolve(__dirname,'../../.qa');fs.mkdirSync(root,{recursive:true});return fs.mkdtempSync(path.join(root,prefix));};
export type TempDir = (prefix: string) => string;

'use strict';
// Test-only internal qualification entry point. Not imported by the app.
const {isMainThread,Worker,workerData,parentPort}: typeof import('node:worker_threads')=require('node:worker_threads');
if(isMainThread){const worker=new Worker(__filename,{workerData:{root:process.argv[2]}});worker.on('message',(v: any)=>process.stdout.write(JSON.stringify(v)));worker.on('error',(e: any)=>{console.error(e);process.exitCode=1;});}
else{const fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path'),{Store}: import('../../src/store.cjs').StoreApi=require('../../src/store.cjs');const request=JSON.parse(fs.readFileSync(path.join(workerData.root,'request.json')));const store=new Store(path.join(workerData.root,'database.sqlite'),{deferred:true});parentPort.postMessage((require('../../src/rich-history.cjs') as import('../../src/rich-history.cjs').RichHistoryApi).approveQualified(store,request));}

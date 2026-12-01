'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{fork}=require('node:child_process');
/** @typedef {{address: string, token: string, instanceId: string, databaseId: string}} Descriptor The host's discovery file. */
/** @typedef {{ready?: boolean, file?: string, id?: number, value?: unknown, error?: string, code?: string}} HostMessage A message from the host process (IPC). */
/** @typedef {{resolve(value: unknown): void, reject(error: unknown): void}} Pending */
/** @typedef {Awaited<ReturnType<typeof host>>} Host */
const wait=(/** @type {number} */ ms)=>new Promise(r=>setTimeout(r,ms));
/** @param {() => unknown} fn @param {string} label */
async function until(fn,label,timeout=15000){const start=Date.now();while(!await fn()){if(Date.now()-start>timeout)throw Error('Timed out: '+label);await wait(20);}}
/** @param {string} root @param {{preloads?: string[]}} [options] */
async function host(root,{preloads=[]}={}){
 const child=fork(path.join(__dirname,'local-qualification-host.cts'),[root],{execArgv:['--require',path.join(__dirname,'history-closed-preload.cts'),...preloads.flatMap(p=>['--require',p]),'--require',path.join(__dirname,'local-crash-preload.cts')],env:{...process.env,SF_TEST_CRASH_ROOT:root},stdio:['ignore','ignore','pipe','ipc'],windowsHide:true});
 /** @type {Descriptor|undefined} */
 let descriptor;
 /** @type {Error|undefined} */
 let readyError;let stderr='',sequence=0;/** @type {Map<number, Pending>} */
 const pending=new Map();/** @type {import('node:stream').Readable} */ (child.stderr).on('data',b=>stderr+=b.toString());
 child.on('message',(/** @type {HostMessage} */ m)=>{if(m.ready)descriptor=JSON.parse(fs.readFileSync(/** @type {string} */ (m.file)));else if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Object.assign(Error(m.error),{code:m.code})):p.resolve(m.value);}}else if(m.error)readyError=Error(m.error);});
 child.on('exit',()=>{readyError??=Error('Qualification host stopped: '+stderr.slice(-1000));for(const p of pending.values())p.reject(readyError);pending.clear();});
 try{await until(()=>{if(readyError)throw readyError;return descriptor;},'host ready');}catch(e){child.kill('SIGKILL');throw e;}
 const command=(/** @type {string} */ op,p={},extra={})=>new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Qualification control timed out: '+op));},20000);timer.unref();const finish=(/** @type {(value: unknown) => void} */ fn)=>(/** @type {unknown} */ value)=>{clearTimeout(timer);fn(value);};pending.set(id,{resolve:finish(resolve),reject:finish(reject)});child.send({id,op,p,...extra},error=>{if(error){pending.delete(id);clearTimeout(timer);reject(error);}});});
 return {child,get descriptor(){return /** @type {Descriptor} */ (descriptor);},command,async refresh(){const {file}=await command('enable');descriptor=JSON.parse(fs.readFileSync(file));},async kill(){if(child.exitCode!==null||child.signalCode!==null)return;const done=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await done;},async close(){if(child.exitCode!==null||child.signalCode!==null)return;await command('close');await until(()=>child.exitCode!==null||child.signalCode!==null,'host exit');}};
}
/** @param {Host|null|undefined} h (the running host) @param {string} route @param {unknown} [body] @param {Record<string, string>} [override] */
async function request(h,route,body,override={}){
 const d=/** @type {Host} */ (h).descriptor,response=await fetch(d.address+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+d.token,'X-SlotForge-Instance':d.instanceId,'X-SlotForge-Database':d.databaseId,'Content-Type':'application/json',...override},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 return {status:response.status,value:await response.json()};
}
/** @param {{progress?: (name: string) => void}} [options] */
async function run({progress=()=>{}}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sf-local-qualify-')),checks=/** @type {string[]} */ ([]),{Store}=/** @type {import('../../src/store.cjs').StoreApi} */ (require('../../src/store.cjs')),f=require('./timing-fixtures.cjs').fixtures();new Store(path.join(root,'database.sqlite')).replace(f.store.snapshot());
 // The running host: unset until host() succeeds, null once it is closed.
 /** @type {Host|null|undefined} */
 let h;const mark=(/** @type {string} */ name)=>{checks.push(name);progress(name);};
 const transfer=(id='batch-a')=>({version:1,databaseId:f.store.data.id,sourceId:'timing-qualification',transferId:id,export:{format:'slotforge-timing-export',fileVersion:1,items:{slotcars:[{id:id+'-car',name:'Recovery car '+id}]}}});
 const receipt=(/** @type {string} */ id)=>request(h,'/v1/local-library/imports/timing-qualification/'+id);
 const crash=async(/** @type {string} */ mode,/** @type {() => Promise<unknown>} */ action)=>{fs.writeFileSync(path.join(root,'crash-arm.json'),JSON.stringify({mode}));const pending=action().then(value=>({value}),error=>({error}));await until(()=>fs.existsSync(path.join(root,'crash-reached.json')),'SQLite '+mode);await /** @type {Host} */ (h).kill();await pending;fs.unlinkSync(path.join(root,'crash-reached.json'));h=await host(root);};
 try{
  h=await host(root);const original=h.descriptor;
  await crash('before-commit',()=>request(h,'/v1/local-library/imports',transfer()));{const missing=await receipt('batch-a');assert.equal(missing.value.code,'IMPORT_NOT_FOUND',JSON.stringify(missing));}mark('process killed inside uncommitted import: no partial submission');
  await crash('after-commit',()=>request(h,'/v1/local-library/imports',transfer()));let r=await receipt('batch-a');assert.equal(r.status,200);assert.equal(r.value.cars[0].status,'pending');assert.equal((await request(h,'/v1/local-library/imports',transfer())).value.duplicate,true);mark('lost import response after commit: one durable pending receipt');
  assert.notEqual(h.descriptor.token,original.token);assert.equal((await request(h,'/v1/status',undefined,{Authorization:'Bearer '+original.token})).status,401);mark('restart replaces stale discovery and rejects old credential');
  const review={id:r.value.submissionId,carId:r.value.cars[0].paddockCarId,decision:'accept',revision:0,fields:['name']};
  await crash('before-commit',()=>/** @type {Host} */ (h).command('review',review,{commandId:'qualification-review-a'}));const rolledBack=(await receipt('batch-a')).value.cars[0];assert.equal(rolledBack.status,'pending');assert.equal(rolledBack.present,false);mark('process killed during approval: car and decision roll back together');
  await crash('after-commit',()=>/** @type {Host} */ (h).command('review',review,{commandId:'qualification-review-a'}));r=await receipt('batch-a');assert.equal(r.value.cars[0].status,'approved');assert.equal(r.value.cars[0].present,true);await h.command('review',review,{commandId:'qualification-review-a'});assert.equal((await request(h,'/v1/local-library/imports',transfer())).value.duplicate,true);mark('lost approval acknowledgement: durable command and transfer receipts recover the mapping');
  await crash('before-commit',()=>request(h,'/v1/timing/sessions',f.normal));assert.equal((await request(h,'/v1/timing/sessions/timing-demo/session-normal')).status,404);mark('process killed during result save: no partial result contribution');
  await crash('after-commit',()=>request(h,'/v1/timing/sessions',f.normal));assert.equal((await request(h,'/v1/timing/sessions',f.normal)).value.duplicate,true);mark('lost result response after commit: retry is idempotent');
  await crash('after-commit',()=>request(h,'/v1/timing/sessions',f.correction));assert.equal((await request(h,'/v1/timing/sessions',f.correction)).value.duplicate,true);await crash('after-commit',()=>request(h,'/v1/timing/sessions',f.withdrawal));assert.equal((await request(h,'/v1/timing/sessions',f.normal)).status,409);assert.equal((await request(h,'/v1/timing/sessions',f.withdrawal)).value.duplicate,true);mark('correction and withdrawal survive lost acknowledgements; stale retry cannot restore results');
  const baseline=await request(h,'/v1/scalable/status');assert.equal(baseline.status,200);assert.equal(typeof baseline.value.cursor,'string');await h.command('backup');await request(h,'/v1/local-library/imports',transfer('rollback'));await h.command('restore');assert.equal((await receipt('rollback')).status,404);const changes=await request(h,'/v1/scalable/changes?kind=cars&cursor='+encodeURIComponent(baseline.value.cursor));assert.equal(changes.status,200);assert.equal(changes.value.resetRequired,true);assert.equal(changes.value.reason,'epoch');mark('same-identity restore invalidates old catch-up cursor and removes rolled-back receipts');
  await h.command('hold');const pending=request(h,'/v1/local-library/imports',transfer('held')).catch(e=>({error:e}));await until(async()=>await /** @type {Host} */ (h).command('pending')>0,'accepted waiting transfer');await h.kill();await pending;h=await host(root);assert.equal((await receipt('held')).status,404);mark('process killed while queued: no ghost transfer');
  await h.command('reset');assert.equal((await request(h,'/v1/local-library/imports',transfer('wrong-database'))).status,409);const status=await request(h,'/v1/status');assert.equal(status.status,200);assert.equal(typeof status.value.id,'string');assert.notEqual(status.value.id,f.store.data.id);mark('new library identity rejects old imports and never silently retargets');
  await h.close();h=null;return {passed:true,checks,scope:'Separate real host process and HTTP client; forced process termination at SQLite commit boundaries. Synthetic local profiles, not physical power loss or two installed applications.'};
 }finally{await h?.kill();if(path.dirname(root)!==os.tmpdir()||!path.basename(root).startsWith('sf-local-qualify-'))throw Error('Unsafe test cleanup');fs.rmSync(root,{recursive:true,force:true});}
}
module.exports={run,request,host,until};

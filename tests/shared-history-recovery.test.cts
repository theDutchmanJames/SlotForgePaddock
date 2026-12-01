'use strict';
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),os: typeof import('node:os')=require('node:os'),path: typeof import('node:path')=require('node:path');
const {host,request,until}: typeof import('./support/local-recovery-qualification.cjs')=require('./support/local-recovery-qualification.cjs'),{Store}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),H: import('../src/shared-history.cjs').SharedHistoryApi=require('../src/shared-history.cjs');
import type { CodedError } from '../types/any-tests-b.js';
import type { Collection } from '../types/domain.js';
/** timing as stored, with the audit trail Collection does not list yet */
type Timing = Collection['timing'] & { audit: unknown[] };
/** a guarded history operation */
type Operation = Parameters<typeof H.receive>[1];
/** a running qualification host process */
type Host = Awaited<ReturnType<typeof host>>;
type Fixtures = typeof import('./support/timing-fixtures.cjs');
test('guarded history recovers real process death before/after commit, including correction and withdrawal',{timeout:120000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sf-local-qualify-history-')),f=(require('./support/timing-fixtures.cjs') as Fixtures).fixtures(),file=path.join(root,'database.sqlite');new Store(file).replace(f.store.snapshot());let h: Host | null | undefined;
 try{
  h=await host(root);const state=(await request(h,'/v1/shared-history/status')).value,create={version:1,databaseId:state.databaseId,recoveryId:state.recoveryId,editor:{installationId:'timing-crash',application:'SlotForge Timing',name:'Test'},operationId:'create',action:'create',sourceId:f.normal.source.id,sessionId:f.normal.sessionId,expected:null,reason:'Reviewed',bundle:{format:'timing-v1',payload:f.normal}};
  const post=(op: unknown)=>request(h,'/v1/shared-history/operations',op),receipt=(id: string)=>request(h,'/v1/shared-history/operations/timing-crash/'+id+'?recoveryId='+create.recoveryId);
  const crash=async(mode: string,op: unknown): Promise<void>=>{fs.writeFileSync(path.join(root,'crash-arm.json'),JSON.stringify({mode}));const pending=post(op).catch((e)=>({error:e.message}));await until(()=>fs.existsSync(path.join(root,'crash-reached.json')),'guarded history '+mode);await h!.kill();await pending;fs.unlinkSync(path.join(root,'crash-reached.json'));h=await host(root);};
  await crash('before-commit',create);assert.equal((await receipt('create')).value.code,'OPERATION_NOT_FOUND');assert.equal(new Store(file).data.timing.sessions.length,0);
  await crash('after-commit',create);const first=await receipt('create');assert.equal(first.status,200);assert.equal((await post(create)).value.duplicate,true);assert.equal((new Store(file).data.timing as Timing).audit.length,1);
  const edit={...create,operationId:'edit',action:'replace',expected:first.value.accepted,bundle:{format:'timing-v1',payload:f.correction}};await crash('after-commit',edit);const second=await receipt('edit');assert.equal(second.status,200);assert.equal((await post(edit)).value.duplicate,true);assert.equal((new Store(file).data.timing as Timing).audit.length,2);
  const withdraw={...create,operationId:'withdraw',action:'withdraw',expected:second.value.accepted,withdrawalReason:'Withdraw reviewed session'};delete (withdraw as Partial<typeof withdraw>).bundle;await crash('after-commit',withdraw);assert.equal((await post(withdraw)).value.duplicate,true);assert.equal((await post(edit)).value.current.state,'withdrawn');assert.equal((new Store(file).data.timing as Timing).audit.length,3);
  await h.command('backup');await h.command('restore');assert.equal((await receipt('create')).value.code,'RECOVERY_CHANGED');assert.equal((await post(create)).value.code,'RECOVERY_CHANGED');await h.close();h=null;
 }finally{await h?.kill();assert.equal(path.dirname(root),os.tmpdir());assert.ok(path.basename(root).startsWith('sf-local-qualify-history-'));fs.rmSync(root,{recursive:true,force:true});}
});
test('publication failure after commit is uncertain and the original receipt survives',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sf-history-publication-'));
 try{const file=path.join(root,'db.sqlite'),f=(require('./support/timing-fixtures.cjs') as Fixtures).fixtures();new Store(file).replace(f.store.snapshot());const store=new Store(file,{deferred:true}),state=H.status(store),op={version:1,databaseId:state.databaseId,recoveryId:state.recoveryId,editor:{installationId:'a',application:'SlotForge Timing',name:'Test'},operationId:'create',action:'create',sourceId:f.normal.source.id,sessionId:f.normal.sessionId,expected:null,reason:'Reviewed',bundle:{format:'timing-v1',payload:f.normal}} as Operation;
  store.finishPersistence=()=>{throw Error('Injected post-commit publication failure');};assert.throws(()=>H.receive(store,op),(e: CodedError)=>e.code==='WRITE_UNCERTAIN');
  const reopened=new Store(file,{deferred:true});assert.equal(H.lookup(reopened,'a','create',op.recoveryId).accepted.revision,1);assert.equal(H.receive(reopened,op).duplicate,true);assert.equal((reopened.data.timing as Timing).audit.length,1);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

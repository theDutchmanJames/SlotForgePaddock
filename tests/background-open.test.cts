'use strict';
/** A store saved to a file (fixture). */
type SavedStore=import('../types/any-tests-a.js').Store&{file: string};
/** What new Store(file,{prepared}) takes; src/collection-open.cjs types recoveryFile unknown, src/store.cjs string. */
type OpenPrepared=NonNullable<NonNullable<ConstructorParameters<import('../src/store.cjs').StoreApi['Store']>[1]>['prepared']>;
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),os: typeof import('node:os')=require('node:os'),path: typeof import('node:path')=require('node:path'),{DatabaseSync}: typeof import('node:sqlite')=require('node:sqlite'),{Worker}: typeof import('node:worker_threads')=require('node:worker_threads');
const {Store}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),storage: import('../src/sqlite-storage.cjs').SqliteStorageApi=require('../src/sqlite-storage.cjs'),{CollectionOpener}: import('../src/collection-open.cjs').CollectionOpenApi=require('../src/collection-open.cjs'),Q: import('../src/sqlite-query.cjs').SqliteQueryApi=require('../src/sqlite-query.cjs');
function fixture(t: import('node:test').TestContext){const folder=fs.mkdtempSync(path.join(os.tmpdir(),'paddock-open-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));const f=(require('./support/timing-fixtures.cjs') as typeof import('./support/timing-fixtures.cjs')).fixtures(),store=new Store(path.join(folder,'database.sqlite')) as SavedStore;store.replace(f.store.snapshot());(require('../src/timing-integration.cjs') as import('../src/timing-integration.cjs').TimingIntegrationApi).receive(store,f.multi as Parameters<import('../src/timing-integration.cjs').TimingIntegrationApi['receive']>[1]);return {folder,store};}
function sql<R>(file: string,fn: (db: import('node:sqlite').DatabaseSync) => R){const db=new DatabaseSync(file);try{return fn(db);}finally{db.close();}}
function version(file: string){return sql(file,(db)=>(db.prepare("SELECT value FROM state WHERE key='query_index_version'").get() as {value: string}).value);}
function authoritative(file: string){return sql(file,(db)=>({records:db.prepare('SELECT * FROM records ORDER BY key').all(),fields:db.prepare('SELECT * FROM record_fields ORDER BY record,path').all(),versions:db.prepare('SELECT * FROM field_versions ORDER BY record,path').all(),journal:db.prepare('SELECT * FROM change_log ORDER BY sequence').all(),receipts:db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%receipt%'").all(),state:db.prepare("SELECT * FROM state WHERE key NOT LIKE 'query_%' ORDER BY key").all()}));}
test('v7 index upgrade runs off-thread, preserves source/cursors and stays deferred',async (t)=>{
 const {store}=fixture(t),before=authoritative(store.file),overview=(require('../src/view-query.cjs') as import('../src/view-query.cjs').ViewQueryApi).view(store,{page:'Overview'});
 sql(store.file,(db)=>db.exec("UPDATE state SET value='7' WHERE key='query_index_version'; DROP TABLE query_performance; CREATE TRIGGER forbid_lap BEFORE INSERT ON query_laps BEGIN SELECT RAISE(ABORT,'Rebuilt laps'); END; CREATE TRIGGER forbid_record BEFORE INSERT ON query_records BEGIN SELECT RAISE(ABORT,'Rebuilt records'); END;"));
 const upgrade=t.mock.method(storage,'upgrade',()=>{throw Error('Upgrade ran on caller thread');}),read=t.mock.method(storage,'read',()=>{throw Error('Loaded whole model on caller thread');});
 let ticks=0;const heartbeat=setInterval(()=>ticks++,1);let opened;try{opened=await Store.open(store.file);}finally{clearInterval(heartbeat);upgrade.mock.restore();read.mock.restore();}
 assert.ok(ticks>0);assert.equal(version(store.file),'8');assert.deepEqual(authoritative(store.file),before);assert.ok(opened.deferredState);assert.equal(opened.deferredState.stats.loadedSections.includes('timing'),false);assert.deepEqual((require('../src/view-query.cjs') as import('../src/view-query.cjs').ViewQueryApi).view(opened,{page:'Overview'}),overview);
 sql(store.file,(db)=>db.exec('DROP TRIGGER forbid_lap; DROP TRIGGER forbid_record'));await opened.mutateAsync('car.save',{id:'car-a',revision:opened.data.cars[0].revision,data:{name:'After upgrade'}},{snapshot:false});assert.equal(new Store(store.file).data.cars[0].name,'After upgrade');
});
test('stale indexes rebuild in the worker and retain exact results and manual data',async (t)=>{
 const {store}=fixture(t),before=store.snapshot();sql(store.file,(db)=>db.exec("UPDATE state SET value='stale' WHERE key='query_index_identity'"));
 const read=t.mock.method(storage,'read',()=>{throw Error('Caller hydrated records');});const opened=await Store.open(store.file);read.mock.restore();assert.ok(opened.deferredState);assert.deepEqual(opened.snapshot(),before);
 const actual=Q.read(opened,null,(r: InstanceType<import('../src/sqlite-query.cjs').SqliteQueryApi['Reader']>)=>(require('../src/query-timing.cjs') as import('../src/query-timing.cjs').QueryTimingApi).page(r,'car-a')).value;assert.deepEqual(actual.aggregate,require('../renderer/timing-results-model.js').aggregate(before.timing.sessions,'car-a'));
});
test('missing derived tables or maintenance triggers are repaired before publication',async (t)=>{
 const {store}=fixture(t);for(const damage of ['DROP TABLE query_performance','DROP TRIGGER query_totals_update','DROP TABLE query_laps']){
  sql(store.file,(db)=>db.exec(damage));const opened=await Store.open(store.file);assert.ok(opened.deferredState);assert.equal(sql(store.file,(db)=>(require('../src/query-index.cjs') as import('../src/query-index.cjs').QueryIndexApi).objectsReady(db)),true);assert.deepEqual(opened.snapshot(),store.snapshot());
 }
});
test('failed background upgrades roll back and can be retried after restart',async (t)=>{
 const {store}=fixture(t),before=authoritative(store.file);sql(store.file,(db)=>db.exec("UPDATE state SET value='7' WHERE key='query_index_version'; CREATE TRIGGER fail_upgrade BEFORE INSERT ON query_performance BEGIN SELECT RAISE(ABORT,'Injected upgrade failure'); END;"));
 await assert.rejects(Store.open(store.file),/Injected upgrade failure/);assert.equal(version(store.file),'7');assert.deepEqual(authoritative(store.file),before);
 sql(store.file,(db)=>db.exec('DROP TRIGGER fail_upgrade'));assert.ok((await Store.open(store.file)).deferredState);assert.equal(version(store.file),'8');
});
test('a changed collection between preparation and adoption is rejected',async (t)=>{
 const {store}=fixture(t),prepared=await (require('../src/collection-open.cjs') as import('../src/collection-open.cjs').CollectionOpenApi).prepare(store.file) as OpenPrepared;store.mutate('settings.save',{name:'Changed elsewhere'});assert.throws(()=>new Store(store.file,{deferred:true,prepared}),(e: NodeJS.ErrnoException)=>e.code==='QUERY_CHANGED');
 const current=await (require('../src/collection-open.cjs') as import('../src/collection-open.cjs').CollectionOpenApi).prepare(store.file);sql(store.file,(db)=>db.prepare("UPDATE state SET value='new-epoch' WHERE key='change_epoch'").run());assert.throws(()=>new Store(store.file,{deferred:true,prepared:current as OpenPrepared}),(e: NodeJS.ErrnoException)=>e.code==='QUERY_CHANGED');
});
test('upgrade rejects a stale expected identity before writing indexes',(t)=>{
 const {store}=fixture(t),before=authoritative(store.file);sql(store.file,(db)=>db.exec("UPDATE state SET value='7' WHERE key='query_index_version'"));assert.throws(()=>storage.upgrade(store.file,'wrong'),/changed before index/);assert.equal(version(store.file),'7');assert.deepEqual(authoritative(store.file),before);
});
test('worker failure waits for exit, rolls back SQL and permits a fresh open',async (t)=>{
 const {store}=fixture(t);let worker,started: (value: unknown) => void;const ready=new Promise(resolve=>started=resolve),opener=new CollectionOpener({createWorker:(file)=>{
  worker=new Worker(`const {parentPort,workerData}=require('node:worker_threads');const db=new(require('node:sqlite').DatabaseSync)(workerData);db.exec("BEGIN IMMEDIATE; UPDATE state SET value='interrupted' WHERE key='query_index_version'");parentPort.postMessage({value:{ready:true}});Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);`,{eval:true,workerData:file});worker.once('message',started);return worker;
 }});const job=opener.prepare(store.file);await ready;await worker!.terminate();await assert.rejects(job,/stopped/);await opener.whenIdle();assert.equal(opener.pending,false);assert.equal(version(store.file),'8');assert.ok((await Store.open(store.file)).deferredState);
});
test('preparation coalesces a file and timeout releases the worker before retry',async (t)=>{
 const {store}=fixture(t);let starts=0;const opener=new CollectionOpener({timeoutMs:50,createWorker:()=>{starts++;return new Worker("Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0)",{eval:true});}});
 const a=opener.prepare(store.file),b=opener.prepare(store.file);assert.equal(a,b);assert.equal(starts,1);await assert.rejects(a,/too long/);assert.equal(opener.pending,false);await opener.whenIdle();assert.ok((await Store.open(store.file)).deferredState);
});
test('Dealership saved copies prepare asynchronously before switching',async (t)=>{
 const {store,folder}=fixture(t),{Club}: import('../src/club.cjs').ClubApi=require('../src/club.cjs'),{Network}: import('../src/network.cjs').NetworkApi=require('../src/network.cjs');const copy=new Store(path.join(folder,'club-copy.json')) as SavedStore;copy.replace({...store.snapshot(),club:{id:'replica-club',replica:true,proposals:[]}});
 fs.writeFileSync(path.join(folder,'club-device.json'),JSON.stringify({version:1,id:'device-test',name:'Test laptop',pair:{databaseId:copy.data.id,clubId:'replica-club',password:'1234'},outbox:[]}));sql(copy.file,(db)=>db.exec("UPDATE state SET value='7' WHERE key='query_index_version'"));
 const network=new Network(store),club=new Club(store,network,folder);t.after(()=>{club.close();network.close();});assert.equal(club.loadedCache,null);assert.equal(club.status().hasCopy,true);assert.equal(club.loadedCache,null);
 const upgrade=t.mock.method(storage,'upgrade',()=>{throw Error('Replica upgraded on caller thread');});await club.switchAsync(true);upgrade.mock.restore();assert.equal(club.active,true);assert.ok(club.cache.deferredState);assert.equal(version(copy.file),'8');assert.equal(club.cache.data.id,copy.data.id);
});

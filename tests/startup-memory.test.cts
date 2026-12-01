const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),os: typeof import('node:os')=require('node:os'),path: typeof import('node:path')=require('node:path'),{DatabaseSync}: typeof import('node:sqlite')=require('node:sqlite');
const {Store,migrate}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),storage: import('../src/sqlite-storage.cjs').SqliteStorageApi=require('../src/sqlite-storage.cjs'),query: import('../src/sqlite-query.cjs').SqliteQueryApi=require('../src/sqlite-query.cjs'),encoding: import('../src/json-encoding.cjs').JsonEncodingApi=require('../src/json-encoding.cjs');
import type { TestContext, CodedError, Loose, FileStore } from '../types/any-tests-b.js';
import type { TimingActive, TimingWithdrawal } from '../types/any-src-services.js';
/** the timing fixtures with their sessions typed as Timing sends them (the support file widens `state` to string) */
type Sessions = Omit<ReturnType<typeof import('./support/timing-fixtures.cjs').fixtures>, 'normal' | 'multi' | 'endurance' | 'correction' | 'withdrawal'> & { normal: TimingActive; multi: TimingActive; endurance: TimingActive; correction: TimingActive; withdrawal: TimingWithdrawal };
import type { MutatePayload } from '../types/mutate.js';
/** a save with its revision guard (MutatePayloads does not list `revision` for this action yet) */
type CarSave = MutatePayload<'car.save'>;
import type { Collection } from '../types/domain.js';
/** a query reader (src/sqlite-query.cts) */
type Reader = InstanceType<import('../src/sqlite-query.cjs').SqliteQueryApi['Reader']>;
/** a storage error with the HTTP status the local API sends */
type HttpError = CodedError & { httpStatus?: number };
function fixture(t: TestContext){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paddock-startup-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const store=new Store(path.join(dir,'db.sqlite')) as FileStore;store.mutate('car.save',{data:{name:'A',picture:'data:image/png;base64,AAAA'}});return {dir,store};}
test('verified startup reuses persisted descriptors without repacking or hydrating media',(t)=>{
 const {store}=fixture(t),lazy: import('../src/lazy-assets.cjs').LazyAssetsApi=require('../src/lazy-assets.cjs');lazy.clearCache();
 const repack=t.mock.method(storage,'pack',()=>{throw Error('Startup repacked the collection');});const opened=new Store(store.file);repack.mock.restore();
 assert.equal(lazy.stats().reads,0);assert.equal(opened.persistedReferences.size,1);assert.equal(opened.data.cars[0].name,'A');
 opened.mutate('car.save',{id:opened.data.cars[0].id,revision:opened.data.cars[0].revision,data:{name:'B',picture:''}} as CarSave);
 assert.equal(opened.persistedReferences.size,0);assert.equal(new Store(store.file).data.cars[0].name,'B');assert.equal(storage.read(store.file,true).cars[0].picture,'data:image/png;base64,AAAA');
});
test('default migration still isolates caller data and owned migration validates corrupted records',(t)=>{
 const {store}=fixture(t),input=store.snapshot(),copy=migrate(input);assert.notEqual(copy,input);copy.cars[0].name='Changed';assert.equal(input.cars[0].name,'A');
 input.cars[0].id='bad id';assert.throws(()=>migrate(input,{owned:true}),/Invalid/);
});
test('duplicate and orphaned manifest records fail rather than returning a partial collection',(t)=>{
 const {store}=fixture(t),db=new DatabaseSync(store.file);const original=db.prepare("SELECT value FROM state WHERE key='manifest'").get()!.value as string,tree=JSON.parse(original),cars=tree.object.find(([key]: [string, unknown])=>key==='cars')[1];cars.array.push(cars.array[0]);db.prepare("UPDATE state SET value=? WHERE key='manifest'").run(JSON.stringify(tree));db.close();assert.throws(()=>new Store(store.file),/duplicate record reference/);
 const fix=new DatabaseSync(store.file);fix.prepare("UPDATE state SET value=? WHERE key='manifest'").run(original);const removed=JSON.parse(original);removed.object.find(([key]: [string, unknown])=>key==='cars')[1].array=[];fix.prepare("UPDATE state SET value=? WHERE key='manifest'").run(JSON.stringify(removed));fix.close();assert.throws(()=>new Store(store.file),/unreferenced records/);
});
test('summary counters agree with full indexed rows through updates, deletes, rollback and rebuild',(t)=>{
 const {store}=fixture(t),file=store.file,expected=()=>{const db=new DatabaseSync(file);try{return db.prepare(`SELECT bucket,status,archived,count(*) n,sum(coalesce(json_extract(aux,'$.quantity'),0)) quantity,sum(CASE WHEN json_extract(aux,'$.quantity')>0 THEN 1 ELSE 0 END) owned,sum(coalesce(json_extract(aux,'$.reserved'),0)) reserved,sum(coalesce(json_extract(aux,'$.incoming'),0)) incoming,sum(CASE WHEN bucket='["installations"]' AND json_extract(aux,'$.removed')=0 THEN coalesce(json_extract(aux,'$.quantity'),0) ELSE 0 END) fitted FROM query_records GROUP BY bucket,status,archived ORDER BY bucket,status,archived`).all().map((r)=>({...r}));}finally{db.close();}},check=()=>{const db=new DatabaseSync(file);try{assert.deepEqual(db.prepare('SELECT * FROM query_totals ORDER BY bucket,status,archived').all().map((r)=>({...r})),expected());}finally{db.close();}};
 check();const part=store.mutate('part.save',{data:{name:'Motor',category:'Motor',quantity:4,tracking:'quantity'}}).result;check();store.mutate('part.install',{carId:store.data.cars[0].id,partId:part,quantity:1,field:'motor'});check();
 store.transact((db: Collection)=>{db.cars[0].archived=true;db.parts[0].quantity=5;db.events=[];});check();const db=new DatabaseSync(file);db.exec('BEGIN; DELETE FROM records; ROLLBACK;');db.close();check();
 const before=query.read(store,null,(r: Reader)=>r.summary()).value,old=new DatabaseSync(file);old.exec("DROP TABLE query_totals; UPDATE state SET value='6' WHERE key='query_index_version'");old.close();const reopened=new Store(file);check();assert.deepEqual(query.read(reopened,null,(r: Reader)=>r.summary()).value,before);
});
test('connection status does not load an inactive remembered Dealership replica',(t)=>{
 const {store,dir}=fixture(t),{Club}: import('../src/club.cjs').ClubApi=require('../src/club.cjs'),{Network}: import('../src/network.cjs').NetworkApi=require('../src/network.cjs'),folder=path.join(dir,'connection');fs.mkdirSync(folder);
 const cache=new Store(path.join(folder,'club-copy.json'));cache.replace({...store.snapshot(),club:{id:'club-fixture',replica:true,proposals:[]}});
 fs.writeFileSync(path.join(folder,'club-device.json'),JSON.stringify({version:1,id:'device-fixture',name:'Laptop',pair:{databaseId:cache.data.id,clubId:'club-fixture',password:'1234'},outbox:[]}));const net=new Network(store),club=new Club(store,net,folder);t.after(()=>{club.close();net.close();});
 assert.equal(club._cache,null);assert.ok(club.protectedFiles().includes(cache.file));assert.equal(club.loadedCache,null);assert.equal(club.status().hasCopy,true);assert.equal(club._cache,null);assert.equal(club.store,store);assert.equal(club.cache.data.id,cache.data.id);assert.ok(club._cache);
});
test('direct JSON measurement matches native encoding for escapes, Unicode, holes and toJSON',()=>{
 const values: unknown[]=[null,true,NaN,Infinity,-0,0,'', 'a\n\t\r"\\\u0000','é漢字😀\ud800',[,undefined,()=>{},Symbol('x'),null],{a:undefined,b:Symbol('x'),c:null},new Date('2026-11-03T00:00:00Z'),new Number(2),new String('ABC'),new Boolean(false),{toJSON(){return {text:'replacement'};}},{a:{toJSON(key: string){return key;}}}];
 let seed=17;const next=(): number=>seed=(seed*16807)%2147483647;for(let i=0;i<250;i++)values.push({['key'+next()]:[String.fromCharCode(next()%65536),next()/71,!!(next()%2),{nested:values[next()%values.length]}]});
 for(const value of values)assert.equal(encoding.byteLength(value),Buffer.byteLength(JSON.stringify(value)));
 const cycle: Loose={};cycle.self=cycle;assert.throws(()=>encoding.byteLength(cycle),/circular/);assert.throws(()=>encoding.byteLength(1n),/BigInt/);assert.throws(()=>encoding.byteLength(undefined),/no JSON/);
});
test('Timing reports collection capacity separately from ordinary storage failures',()=>{
 const {fixtures}: typeof import('./support/timing-fixtures.cjs')=require('./support/timing-fixtures.cjs'),timing: import('../src/timing-integration.cjs').TimingIntegrationApi=require('../src/timing-integration.cjs'),f=fixtures() as Sessions;
 f.store.transact=()=>{const R: import('../src/storage-resources.cjs').StorageResources=require('../src/storage-resources.cjs');R.checkCollectionSize(R.METADATA_LIMIT+1);};assert.throws(()=>timing.receive(f.store,f.normal),(e: HttpError)=>e.apiCode==='CAPACITY_EXCEEDED'&&e.httpStatus===507);
 f.store.transact=()=>{throw Error('disk failure');};assert.throws(()=>timing.receive(f.store,f.normal),(e: HttpError)=>e.apiCode==='STORAGE_FAILED'&&e.httpStatus===500);
});


test('counter upgrade preserves existing lap and car indexes instead of rebuilding every record',(t)=>{
 const {store}=fixture(t),db=new DatabaseSync(store.file);
 db.exec("UPDATE state SET value='6' WHERE key='query_index_version'; CREATE TRIGGER forbid_rebuild BEFORE INSERT ON query_records BEGIN SELECT RAISE(ABORT,'Rebuilt record projection'); END");db.close();
 const reopened=new Store(store.file);assert.equal(query.read(reopened,null,(r: Reader)=>r.summary()).value.cars,1);
 const check=new DatabaseSync(store.file);assert.equal(check.prepare("SELECT value FROM state WHERE key='query_index_version'").get()!.value,'8');assert.ok(check.prepare("SELECT 1 FROM sqlite_master WHERE name='forbid_rebuild'").get());check.close();
});

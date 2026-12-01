'use strict';
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),os: typeof import('node:os')=require('node:os'),path: typeof import('node:path')=require('node:path'),{DatabaseSync}: typeof import('node:sqlite')=require('node:sqlite');
const {produce}: import('../src/record-draft.cjs').RecordDraft=require('../src/record-draft.cjs'),{cloneJSON}: import('../src/json-data.cjs').JsonData=require('../src/json-data.cjs'),{Store}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),S: import('../src/sqlite-storage.cjs').SqliteStorageApi=require('../src/sqlite-storage.cjs'),lazy: import('../src/lazy-assets.cjs').LazyAssetsApi=require('../src/lazy-assets.cjs'),E: import('../src/json-encoding.cjs').JsonEncodingApi=require('../src/json-encoding.cjs');
import type { TestContext, Loose, FileStore, Store as OpenStore } from '../types/any-tests-b.js';
import type { LazyAsset, TimingActive, TimingWithdrawal } from '../types/any-src-services.js';
/** the timing fixtures with their sessions typed as Timing sends them (the support file widens `state` to string) */
type Sessions = Omit<ReturnType<typeof import('./support/timing-fixtures.cjs').fixtures>, 'normal' | 'multi' | 'endurance' | 'correction' | 'withdrawal'> & { normal: TimingActive; multi: TimingActive; endurance: TimingActive; correction: TimingActive; withdrawal: TimingWithdrawal };
/** packChanges' string cache; the tests leave it out (undefined) to get a fresh one */
type Cache = Parameters<typeof S.packChanges>[2];
/** a collection with fields a later Paddock version added */
type Future = Collection & Loose;
/** a synthetic lazy-asset handle (only what attach reads in this test) */
type Handle = Parameters<typeof lazy.attach>[2];
/** what the snapshot service reads from its Dealership: the test passes only the store and folder */
type SnapshotHost = ConstructorParameters<ClubSyncApi['Snapshots']>[0];
import type { MutatePayload } from '../types/mutate.js';
/** a save with its revision guard (MutatePayloads does not list `revision` for this action yet) */
type CarSave = MutatePayload<'car.save'>;
import type { Collection, Part } from '../types/domain.js';
type ClubSyncApi = import('../src/club-sync.cjs').ClubSyncApi;
function fixture(t: TestContext){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paddock-record-drafts-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const s=new Store(path.join(dir,'db.sqlite')) as FileStore;s.mutate('car.save',{data:{name:'A',picture:'data:image/png;base64,AAAA'}});s.mutate('car.save',{data:{name:'B'}});return {s,dir};}
test('drafts isolate nested edits, preserve untouched identities and return detached draft results',()=>{
 const base={cars:[{id:'a',tech:{motor:'old'}},{id:'b',tech:{motor:'keep'}}],settings:{theme:'dark'}},before=JSON.stringify(base);
 const {data,result}=produce(base,(d)=>{d.cars[0].tech.motor='new';return {car:d.cars[0]};});assert.equal(JSON.stringify(base),before);assert.notEqual(data.cars[0],base.cars[0]);assert.equal(data.cars[1],base.cars[1]);assert.equal(data.settings,base.settings);assert.equal(result.car,data.cars[0]);assert.doesNotThrow(()=>structuredClone(result));const accessor: { value?: unknown }={};Object.defineProperty(accessor,'value',{enumerable:true,configurable:true,get(){throw Error('Do not read');}});const cleared=produce(accessor,(d)=>{d.value=undefined;});assert.equal(Object.hasOwn(Object.getOwnPropertyDescriptor(cleared.data,'value')!,'value'),true);assert.equal(cleared.data.value,undefined);
 assert.throws(()=>produce(base,(d)=>{d.cars[0].tech.motor='bad';throw Error('abort');}),/abort/);assert.equal(JSON.stringify(base),before);
});
test('new records, mixed local references, reorder, truncation and deletion match ordinary JSON mutation',()=>{
 const base: { rows: { id: string; values: number[] }[]; flags: { one: boolean; two?: boolean } }={rows:[{id:'a',values:[1,2]},{id:'b',values:[3]}],flags:{one:true,two:false}};
 for(let i=0;i<40;i++){const action=(d: typeof base)=>{const fresh={id:'new',values:[] as number[]};d.rows.push(fresh);d.rows.find((r)=>r.id==='new')!.values.push(i);fresh.values.push(i+1);d.rows[0].values.splice(0,1,i);if(i%2)d.rows.reverse();if(i%3===0)d.rows.length=2;delete d.flags.two;Object.defineProperty(d.flags,'custom',{value:i,writable:true,configurable:true,enumerable:true});return d.rows;};const expected=cloneJSON(base);action(expected);const actual=produce(base,action);assert.deepEqual(actual.data,expected);assert.deepEqual(actual.result,expected.rows);assert.deepEqual(base.rows[0].values,[1,2]);}
});

test('fast array insertion retains accessed children, local new records and rollback isolation',()=>{
 const base={rows:[{id:'a',value:1},{id:'b',value:2}],other:{value:3}},before=JSON.stringify(base);
 const action=(d: typeof base)=>{const first=d.rows[0],second=d.rows[1],fresh={id:'fresh',value:0};d.rows.unshift(fresh);first.value=10;d.rows.push({id:'last',value:4});second.value=20;fresh.value=30;d.rows.unshift({id:'head',value:5});d.rows[2].value++;return {first,second,rows:d.rows};};
 const expected=cloneJSON(base);action(expected);const actual=produce(base,action);assert.deepEqual(actual.data,expected);assert.equal(actual.result.first,actual.data.rows[2]);assert.equal(actual.result.second,actual.data.rows[3]);assert.equal(actual.data.other,base.other);assert.equal(JSON.stringify(base),before);
 assert.throws(()=>produce(base,(d)=>{action(d);throw Error('abort');}),/abort/);assert.equal(JSON.stringify(base),before);
 const borrowed: unknown[]=[];produce(base,(d: { rows: unknown[] })=>{assert.equal(d.rows.push.call(borrowed,'ok'),1);});assert.deepEqual(borrowed,['ok']);
});

test('read-only drafts do not enumerate untouched records or hydrate lazy properties',()=>{
 let enumerations=0,reads=0;const row=new Proxy({id:'a',value:1},{ownKeys(target){enumerations++;return Reflect.ownKeys(target);}}),base={rows:[row],picture:''};Object.defineProperty(base,'picture',{enumerable:true,configurable:true,get(){reads++;throw Error('Original read');}});
 const result=produce(base,(d)=>d.rows.find((r)=>r.id==='a')!.value);assert.equal(result.data,base);assert.equal(result.result,1);assert.equal(enumerations,0);assert.equal(reads,0);
 const changed=produce(base,(d)=>{d.rows.unshift({id:'b',value:2});});assert.equal(changed.data.rows[1],row);assert.equal(reads,0);
});

test('committed manifest reuse matches full packing through inserts, removals, reorder and shape changes',()=>{
 const base={id:'db',revision:1,cars:[{id:'a',name:'A'},{id:'b',name:'B'}],parts:[{id:'p',quantity:2}],events:[{id:'e',title:'Old'}],timing:{sessions:[],key:'secret'},extra:{text:'before'}};
 const actions: ((d: any) => void)[]=[(d)=>{d.events.unshift({id:'new',title:'New'});},(d)=>{d.cars.reverse();d.cars[0].name='Changed';},(d)=>{d.parts.splice(0,1);delete d.extra;},(d)=>{d.timing.sessions.push({id:'session',laps:[]});d.timing.key='changed';},(d)=>{delete d.timing;d.extra=[{id:'extra',text:'after'}];},(d)=>{d.events={value:'new shape'};d.parts.push({id:'q',quantity:1});}]; // any: deliberately malformed data
 for(const action of actions){const prior=S.pack(base),after=produce(base,(d)=>{action(d);d.revision++;}).data,delta=S.packChanges(base,after,undefined as unknown as Cache,prior.manifest),full=S.pack(after),merged=new Map<string, string>(prior.records.map((r)=>[r.key,r.json]));for(const key of delta.removed!)merged.delete(key);for(const r of delta.records)merged.set(r.key,r.json);assert.equal(delta.manifest,full.manifest);assert.deepEqual([...merged].sort(),full.records.map((r)=>[r.key,r.json]).sort());}
});

test('incremental packing does not read records in unchanged inventory lists',()=>{
 let reads=0;const parts=new Proxy([{id:'p',quantity:2}],{get(target,key,receiver){if(key==='0')reads++;return Reflect.get(target,key,receiver);}}),before={id:'db',revision:1,parts,events:[]},manifest=S.pack(before).manifest;reads=0;
 const delta=S.packChanges(before,{...before,revision:2,events:[{id:'e',title:'New'}]},undefined as unknown as Cache,manifest);assert.equal(reads,0);assert.deepEqual(delta.removed,[]);assert.equal(delta.records.length,2);
});
test('drafts preserve lazy originals and do not rewrite unrelated parts on general commands',async (t)=>{
 const {s}=fixture(t),id=s.mutate('part.save',{data:{name:'Motor',quantity:3,tracking:'quantity'}}).result,unchanged=s.data.cars[1];lazy.clearCache();
 await s.mutateAsync('part.install',{carId:s.data.cars[0].id,partId:id,quantity:1,field:'motor'},{snapshot:false});assert.equal(s.data.cars[1],unchanged);assert.ok(s.lastWrite!.submittedRecords<10);assert.equal(s.lastWrite!.assetWrites,0);assert.equal(lazy.stats().reads,0);
 const before=JSON.stringify(s.data),db=new DatabaseSync(s.file);db.exec("CREATE TRIGGER fail_draft BEFORE UPDATE ON records BEGIN SELECT RAISE(ABORT,'disk failed'); END");db.close();assert.throws(()=>s.mutate('work.add',{carId:s.data.cars[0].id,type:'modification',title:'Must roll back'}),/disk failed/);assert.equal(JSON.stringify(s.data),before);
});
test('aggregate media above 200 MiB stays lazy and metadata accounting remains exact after edits',()=>{
 const s=new Store();s.mutate('car.save',{data:{name:'Seed'}});const seed=s.data.cars[0],db=s.snapshot();db.cars=Array.from({length:30},(_,i)=>({...cloneJSON(seed),id:i?'car-'+i:seed.id}));
 for(const c of db.cars)lazy.attach(c,'picture',{file:'synthetic',meta:{hash:'a'.repeat(64),photo:true,chars:8*1024*1024},read(){throw Error('Original hydrated');}} as unknown as Handle);
 s.replace(db);assert.ok(E.byteLength(s.data)>200*1024*1024);assert.ok(E.metadataByteLength(s.data)<100000);
 s.mutate('car.save',{id:seed.id,revision:seed.revision,data:{name:'Above old limit'}} as CarSave,{snapshot:false});s.mutate('work.add',{carId:seed.id,type:'maintenance',title:'Service'},{snapshot:false});assert.equal(s.data.cars[0].name,'Above old limit');
});
test('metadata-only baseline matches a replica, ignores review bookkeeping and detects physical changes without originals',(t)=>{
 const {s,dir}=fixture(t),D: import('../src/review-baseline.cjs').ReviewBaseline=require('../src/review-baseline.cjs'),M: import('../src/club-model.cjs').ClubModelApi=require('../src/club-model.cjs');s.transact((db: Collection)=>{db.club={id:'club-1',proposals:[]};db.timing.key='1'.repeat(64);});const copy=new Store(path.join(dir,'copy.sqlite'));copy.replace(M.shared(s.data));lazy.clearCache();assert.equal(D.digest(s),D.digest(copy));const baseline=D.digest(s);s.transact((db: Collection)=>{db.timing.key='2'.repeat(64);});assert.equal(D.digest(s),baseline);s.mutate('work.add',{carId:s.data.cars[0].id,type:'modification',title:'A physical change'});assert.notEqual(D.digest(s),baseline);assert.equal(lazy.stats().reads,0);
});
test('streamed shared snapshots exclude credentials, preserve originals lazily and never overwrite an existing file',(t)=>{
 const {s,dir}=fixture(t);s.transact((db: Collection)=>{db.club={id:'club-1',proposals:[]};db.timing.key='1'.repeat(64);});const file=path.join(dir,'snapshot');lazy.clearCache();const info=S.sharedSnapshot(s,file,1024*1024),content=fs.readFileSync(file),p=JSON.parse(content);assert.equal(info.size,content.length);assert.ok(!p.rows.some(([key]: [string, ...unknown[]])=>key==='["timing","key"]'));assert.equal(info.hashes.size,1);assert.equal(lazy.stats().reads,0);assert.throws(()=>S.sharedSnapshot(s,file,1024*1024),/exist/i);assert.deepEqual(fs.readFileSync(file),content);assert.throws(()=>S.sharedSnapshot(s,path.join(dir,'too-small'),10),/transfer limit/);assert.equal(fs.existsSync(path.join(dir,'too-small')),false);
});
test('metadata usage equals complete measurement after both targeted and general writes',(t)=>{
 const {s}=fixture(t);const check=(): void=>{const db=new DatabaseSync(s.file,{readOnly:true});try{const usage=s.storageUsage(db);assert.equal(usage.logicalBytes,E.byteLength(s.data));assert.equal(usage.metadataBytes,E.metadataByteLength(s.data));assert.equal(usage.logicalLimit,null);}finally{db.close();}};
 check();s.mutate('car.save',{id:s.data.cars[0].id,revision:s.data.cars[0].revision,data:{picture:'',name:'Changed'}} as CarSave);check();s.mutate('work.add',{carId:s.data.cars[0].id,type:'maintenance',title:'Check'});check();const reopened=new Store(s.file),db=new DatabaseSync(s.file,{readOnly:true});try{assert.equal(reopened.storageUsage(db).metadataBytes,E.metadataByteLength(reopened.data));}finally{db.close();}
});

test('extension scalar images remain lazy through open, general writes and sync decoding',(t)=>{
 const {s}=fixture(t),picture='data:image/png;base64,AAAA';s.transact((db: Collection)=>{(db as Future).futurePicture=picture;(db as Future).futurePictures=[picture];db.club={id:'club-1',proposals:[]};});lazy.clearCache();const next=new Store(s.file) as FileStore;assert.equal(lazy.stats().reads,0);assert.ok(lazy.property(next.data,'futurePicture'));assert.ok(lazy.property((next.data as Future).futurePictures,0));next.mutate('car.save',{id:next.data.cars[0].id,revision:next.data.cars[0].revision,data:{name:'Lazy extension edit'}} as CarSave,{snapshot:false});assert.equal(lazy.stats().reads,0);next.mutate('work.add',{carId:next.data.cars[0].id,type:'maintenance',title:'Extension check'});assert.equal(lazy.stats().reads,0);
 const packed=S.pack(next.data),assets=new Map<string, ReturnType<typeof lazy.asset>>(S.availableAssetMetadata(next.file,[...new Set<string>(packed.records.flatMap((r)=>r.refs))]).map((m)=>[m.hash,lazy.asset(next.file,m)]));const decoded=(require('../src/club-sync.cjs') as ClubSyncApi).decode(JSON.parse(packed.manifest),new Map<string, string>(packed.records.map((r)=>[r.key,r.json])),assets);assert.ok(lazy.property(decoded,'futurePicture'));assert.ok(lazy.property((decoded as Future).futurePictures,0));assert.equal(lazy.stats().reads,0);assert.equal((decoded as Future).futurePicture,picture);assert.equal(((decoded as Future).futurePictures as string[])[0],picture);
});

test('published review baseline fixture matches the production digest',()=>{const dir=path.join(__dirname,'./fixtures/contracts/dealership-sync-v2'),sample=JSON.parse(fs.readFileSync(path.join(dir,'review-baseline.json'))),snapshot=JSON.parse(fs.readFileSync(path.join(dir,sample.snapshot)));const data=(require('../src/club-sync.cjs') as ClubSyncApi).decode(JSON.parse(snapshot.manifest),new Map<string, string>(snapshot.rows),new Map<string, LazyAsset>());assert.equal((require('../src/review-baseline.cjs') as import('../src/review-baseline.cjs').ReviewBaseline).digest({data} as OpenStore),sample.digest);});

test('copy-on-write validation skips unchanged lap bodies but revalidates altered payloads, keys and stock',()=>{
 const timing: import('../src/timing-integration.cjs').TimingIntegrationApi=require('../src/timing-integration.cjs'),schema: import('../src/timing-schema.cjs').TimingSchemaApi=require('../src/timing-schema.cjs'),f=(require('./support/timing-fixtures.cjs') as typeof import('./support/timing-fixtures.cjs')).fixtures() as Sessions,s=f.store;timing.receive(s,f.normal);const validate=schema.validate;let calls=0;schema.validate=(...args: Parameters<typeof validate>)=>{calls++;return validate(...args);};
 try{s.mutate('work.add',{carId:'car-a',type:'maintenance',title:'No lap rescan'},{snapshot:false});assert.equal(calls,0);const before=JSON.stringify(s.data);assert.throws(()=>s.transact((d: Collection)=>{(d.timing.sessions[0].payload as TimingActive).participants[0].laps[0].durationMs=-1;}));assert.equal(JSON.stringify(s.data),before);assert.ok(calls>0);assert.throws(()=>s.transact((d: Collection)=>{d.timing.key='0'.repeat(64);}));assert.equal(JSON.stringify(s.data),before);assert.throws(()=>s.transact((d: Collection)=>{d.cars[0].name='';}),/name/i);assert.equal(JSON.stringify(s.data),before);
 const part=s.mutate('part.save',{data:{name:'Stock check',quantity:2,tracking:'quantity'}}).result;s.mutate('part.install',{carId:'car-a',partId:part,quantity:2,field:'motor'});assert.throws(()=>s.transact((d: Collection)=>{d.parts.find((p: Part)=>p.id===part)!.quantity=1;}),/stock|quantity/i);
 }finally{schema.validate=validate;}
});

test('snapshot progress renews an idle timeout without allowing an abandoned offer to live forever',(t)=>{
 const {s,dir}=fixture(t),snapshots=new ((require('../src/club-sync.cjs') as ClubSyncApi).Snapshots)({main:s,folder:dir} as SnapshotHost),originalNow=Date.now;try{const offer=snapshots.create(),first=snapshots.sessions.get(offer.id)!.expires;Date.now=()=>first-1000;assert.ok(snapshots.get(offer.id));Date.now=()=>first+1000;assert.ok(snapshots.get(offer.id));const expiry=snapshots.sessions.get(offer.id)!.expires;Date.now=()=>expiry+1;assert.throws(()=>snapshots.get(offer.id),/expired/);assert.equal(snapshots.sessions.size,0);}finally{Date.now=originalNow;snapshots.close();}
});

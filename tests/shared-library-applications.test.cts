'use strict';
// Library 1.2.1: SlotForge Grid may sign its own history, stored history accepts any SlotForge application, and each race's
// "recorded by" application, with the `application` filter, separates the applications' races without storing anything new.
import type { TestContext, CodedError, TempDir } from '../types/any-tests-b.js';
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
const {open,version}: import('../packages/shared-library/index.cjs').SharedLibraryApi=require('../packages/shared-library/index.cjs');
const S: import('../src/shared-history-schema.cjs').SharedHistorySchemaApi=require('../src/shared-history-schema.cjs');
const apps: import('../src/slotforge-applications.cjs').SlotforgeApplicationsApi=require('../src/slotforge-applications.cjs');
const editor=(application: string,installationId=application.split(' ')[1])=>({installationId,application,name:application.split(' ')[1]+' Race Director'});
async function fixture(t: TestContext){
 const root=(require('./support/temp-dir.cjs') as TempDir)('apps-'),h=await open({application:'SlotForge Timing',installationId:'Timing',sharedRoot:root});
 t.after(async()=>{await h.close();fs.rmSync(root,{recursive:true,force:true});});
 const s=await h.status(),identity={databaseId:s.databaseId,recoveryId:s.recoveryId},car=(await h.carWrite({...identity,operationId:'car',action:'create',set:{name:'Grid car'}})).car;
 const others: {id: string}[]=[];
 const race=async(operationId: string,sourceId: string,sessionId: string,application: string,installationId?: string)=>{
  const bundle=JSON.parse(fs.readFileSync(path.join(__dirname,'./fixtures/contracts/shared-racing-history-v1/fixtures/classes-and-eligibility.json'),'utf8')).bundle;bundle.context.scoringSnapshot=null;
  for(let i=0;i<bundle.race.participants.length;i++){
   if(i&&!others[i])others[i]=(await h.carWrite({...identity,operationId:'other-'+i,action:'create',set:{name:'Other car '+i}})).car;
   const c=i?others[i]:car;bundle.race.participants[i].carId=c.id;bundle.race.participants[i].configuration=(await h.profile({carId:c.id})).configuration;}
  const operation={version:1,...identity,operationId,sourceId,sessionId,editor:editor(application,installationId),reason:'Recorded evidence',action:'create',expected:null,bundle};
  return {operation,receipt:await h.historyWrite(operation)};};
 // A correction (replace) of a race by another editor.
 const correct=async(previous: {operation: Record<string, unknown>;receipt: {accepted: unknown}},operationId: string,application: string)=>{
  const operation={...previous.operation,operationId,action:'replace',expected:previous.receipt.accepted,editor:editor(application),reason:'Corrected time'};
  return {operation,receipt:await h.historyWrite(operation)};};
 return {h,root,identity,car,race,correct};}

test('the library reports version 1.2.1 and the applications capability',async (t)=>{
 const {h}=await fixture(t);assert.equal(version,'1.2.1');assert.equal((await h.status()).capabilities.applications,1);
});

test('each race keeps the application that first recorded it, whoever edits it later',async (t)=>{
 const {h,race,correct}=await fixture(t);
 const timing=await race('timing-race','timing-source','race-1','SlotForge Timing');
 const grid=await race('grid-race','grid-source','race-1','SlotForge Grid');
 // Grid writes under the Timing name until every engine is on 1.2.1: those races stay Timing's.
 await race('grid-early','grid-source','race-0','SlotForge Timing');
 // Paddock corrections never move a race: not Timing's to Paddock, not Grid's.
 await correct(timing,'fix-timing','SlotForge Paddock');
 const fixedGrid=await correct(grid,'fix-grid','SlotForge Paddock');
 await correct(fixedGrid,'timing-fixes-grid','SlotForge Timing');
 // Nor do edits by another racing application.
 const edited=await correct(await race('timing-race-2','timing-source','race-2','SlotForge Timing'),'grid-edits-timing','SlotForge Grid');
 await correct(edited,'timing-edits-back','SlotForge Timing');
 // Paddock does not race: a race it writes first (Historical Review, an adoption on a Paddock handle) counts as Timing.
 await race('review','imported-source','race-1','SlotForge Paddock','paddock-review');
 await race('paddock-first','timing-source','race-3','SlotForge Paddock','Paddock');
 assert.deepEqual((await h.sources()).rows,[
  {sourceId:'grid-source',application:'SlotForge Grid',sessions:1},
  {sourceId:'grid-source',application:'SlotForge Timing',sessions:1},
  {sourceId:'imported-source',application:'SlotForge Timing',sessions:1},
  {sourceId:'timing-source',application:'SlotForge Timing',sessions:3}]);
 assert.deepEqual((await h.sources({application:'SlotForge Grid'})).rows,[{sourceId:'grid-source',application:'SlotForge Grid',sessions:1}]);
 const list=async(application: string)=>(await h.historyRead({kind:'sessions',application})).entries.map((e: {sourceId: string;sessionId: string})=>e.sourceId+'/'+e.sessionId).sort();
 assert.deepEqual(await list('SlotForge Grid'),['grid-source/race-1']);
 assert.deepEqual(await list('SlotForge Timing'),['grid-source/race-0','imported-source/race-1','timing-source/race-1','timing-source/race-2','timing-source/race-3']);
 assert.deepEqual(await list('SlotForge Paddock'),[]);
 for(const bad of [{application:'Grid'},{application:'SlotForge'},{application:7},{sourceId:'x'}])
  await assert.rejects(h.sources(bad),(e: CodedError)=>e.code==='INVALID_QUERY');
});

test('the application filter separates Timing and Grid races in every read',async (t)=>{
 const {h,car,race}=await fixture(t);
 await race('timing-race','timing-source','race-1','SlotForge Timing');
 await race('grid-race','grid-source','race-1','SlotForge Grid');
 const sessions=async(application?: string)=>(await h.historyRead({kind:'sessions',...(application?{application}:{})})).entries.map((s: {sourceId: string})=>s.sourceId).sort();
 assert.deepEqual(await sessions(),['grid-source','timing-source']);
 assert.deepEqual(await sessions('SlotForge Timing'),['timing-source']);
 assert.deepEqual(await sessions('SlotForge Grid'),['grid-source']);
 assert.deepEqual(await sessions('SlotForge Paddock'),[]);
 const both=await h.historyRead({kind:'statistics',carId:car.id}),timing=await h.historyRead({kind:'statistics',carId:car.id,application:'SlotForge Timing'});
 assert.equal(both.acceptedSessions,2);assert.equal(timing.acceptedSessions,1);assert.equal(timing.validLaps*2,both.validLaps);
 const home=async(application?: string)=>(await h.timingRead({kind:'home',carId:car.id,...(application?{application}:{})})).summary;
 assert.equal((await home()).acceptedSessions,2);assert.equal((await home('SlotForge Timing')).acceptedSessions,1);assert.equal((await home('SlotForge Grid')).acceptedSessions,1);
 const records=async(application?: string)=>(await h.timingRead({kind:'records',...(application?{application}:{})})).rows.map((r: {sourceId: string})=>r.sourceId);
 assert.ok((await records()).includes('grid-source'));assert.ok(!(await records('SlotForge Timing')).includes('grid-source'));assert.ok((await records('SlotForge Grid')).every((s: string)=>s==='grid-source'));
 const results=async(application?: string)=>(await h.timingRead({kind:'resultSessions',...(application?{application}:{})})).rows.map((r: {sourceId: string})=>r.sourceId).sort();
 assert.deepEqual(await results(),['grid-source','timing-source']);assert.deepEqual(await results('SlotForge Timing'),['timing-source']);
 await assert.rejects(h.timingRead({kind:'records',application:'Grid'}),(e: CodedError)=>e.code==='INVALID_QUERY');
 await assert.rejects(h.timingRead({kind:'classes',application:'SlotForge Grid'}),(e: CodedError)=>e.code==='INVALID_QUERY');
 await assert.rejects(h.historyRead({kind:'sessions',application:'SlotForge'}),(e: CodedError)=>e.code==='INVALID_QUERY');
 await assert.rejects(h.historyRead({kind:'detail',sourceId:'grid-source',sessionId:'race-1',application:'SlotForge Timing'}),(e: CodedError)=>e.code==='INVALID_QUERY');
});

test('Timing original-only evidence stays with Timing under the application filter',async (t)=>{
 const {h,identity,car}=await fixture(t);
 await h.originalHistoryWrite({...identity,sourceId:'timing-source',originalId:'token',sessionId:'token',operationId:'token',reason:'Original token evidence',action:'create',expectedRevision:0,carIds:[car.id],projectionReason:'Token evidence',rawOriginal:{session:{id:'token'},laps:[{carId:car.id,time:1}]}});
 assert.deepEqual((await h.timingRead({kind:'resultSessions',application:'SlotForge Timing'})).rows.map((r: {sessionId: string})=>r.sessionId),['token']);
 assert.deepEqual((await h.timingRead({kind:'resultSessions',application:'SlotForge Grid'})).rows,[]);
});

test('new writes name a known application; stored history accepts any SlotForge application',async (t)=>{
 const {race}=await fixture(t);
 await assert.rejects(race('future','future-source','race-1','SlotForge Future'));
 await assert.rejects(race('other','other-source','race-1','Other App'));
 for(const name of apps.KNOWN)assert.ok(apps.isApplication(name));
 for(const name of ['SlotForge Future','SlotForge Pit Wall Pro'])assert.ok(apps.isApplication(name),name);
 for(const name of ['SlotForge','slotforge Grid','SlotForge grid','Other App','SlotForge A B C D','SlotForge Grid '])assert.ok(!apps.isApplication(name),name);
 const stored=S.audit.properties.operation,row=(application: string)=>({version:1,databaseId:'db',recoveryId:'rec',operationId:'op',editor:{installationId:'x',application,name:'n'},requestHash:'a'.repeat(64),reason:''});
 assert.doesNotThrow(()=>S.validate(row('SlotForge Future'),stored));
 assert.throws(()=>S.validate(row('Other App'),stored));
});

test('a library with Grid races backs up, restores and reopens',async (t)=>{
 const {h,root,race}=await fixture(t);
 await race('grid-race','grid-source','race-1','SlotForge Grid');
 const s=await h.status(),source=path.join(root,'grid.sfpbackup');
 await h.backup({databaseId:s.databaseId,recoveryId:s.recoveryId,revision:s.revision,destination:source});
 const restored=await h.restore({databaseId:s.databaseId,recoveryId:s.recoveryId,revision:s.revision,source,operationId:'restore-grid'});
 assert.equal(restored.status,'restored');await h.close();
 const again=await open({application:'SlotForge Paddock',installationId:'Paddock',sharedRoot:root});
 try{assert.deepEqual((await again.sources()).rows,[{sourceId:'grid-source',application:'SlotForge Grid',sessions:1}]);
  const {Store}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),store=new Store((await again.status()).file);
  assert.equal(store.data.timing.sessions.length,1,'a full load validates the Grid audit row');}
 finally{await again.close();}
});

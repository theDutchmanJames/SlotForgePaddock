'use strict';
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
const {Store}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),{Network}: import('../src/network.cjs').NetworkApi=require('../src/network.cjs'),{Club}: import('../src/club.cjs').ClubApi=require('../src/club.cjs');
async function fixture(t: import('node:test').TestContext,online=false){const root=(require('./support/temp-dir.cjs') as import('./support/temp-dir.cjs').TempDir)('disable-club-'),store=new Store(path.join(root,'database.sqlite')) as import('../types/any-tests-a.js').Store&{file: string} /* made with a file */;store.mutate('car.save',{data:{name:'Keep this car'}});const network=new Network(store),club=new Club(store,network,root);club.enable('Home','test password');if(online)await network.start();t.after(async()=>{club.close();await network.stop();network.close();fs.rmSync(root,{recursive:true,force:true});});const input=()=>({databaseId:store.data.id,clubId:store.data.club?.id,revision:store.data.revision,recoveryId:(require('../src/sqlite-storage.cjs') as import('../src/sqlite-storage.cjs').SqliteStorageApi).syncState(store.file).epoch});return {root,store,network,club,input};}

for(const online of [false,true])test('turn off Dealership '+(online?'online':'offline')+' keeps library data, backs up proposals and allows direct local saves',async (t)=>{
 const {root,store,network,club,input}=await fixture(t,online);await club.propose('car.save',{data:{name:'Pending car'}});
 const shared=await (require('../packages/shared-library/index.cjs') as import('../packages/shared-library/index.cjs').SharedLibraryApi).open({application:'SlotForge Timing',installationId:'Timing',sharedRoot:path.join(root,'shared'),legacyPaddockPath:store.file} as Parameters<import('../packages/shared-library/index.cjs').SharedLibraryApi['open']>[0]);try{
  await (require('../src/domain-tasks.cjs') as import('../src/domain-tasks.cjs').DomainTasksApi).run(store,{kind:'refresh',databaseId:store.data.id});const before=store.snapshot(),identity=input(),start=await shared.status();await club.disableAsync(identity);assert.equal(club.status().role,'personal');assert.equal(store.data.club,null);assert.equal(network.server,null);assert.equal(network.access('test password'),null);
  for(const key of Object.keys(before))if(!['club','revision'].includes(key))assert.deepEqual(store.data[key as keyof typeof before],before[key as keyof typeof before],key);
  const staged=path.join(root,'restored.sqlite');(require('../src/portable-backup.cjs') as import('../src/portable-backup.cjs').PortableBackupApi).stageBackup(club.backupPath!/* disabling made a backup */,staged);assert.equal(new Store(staged).data.club!.proposals[0].status,'pending');assert.equal(new Store(store.file).data.club,null); // !: the fixture has these
  const after=await shared.status();assert.equal(after.databaseId,start.databaseId);assert.equal(after.recoveryId,start.recoveryId);assert.equal((await shared.car(before.cars[0].id)).fields.name,'Keep this car');
  const saved=await club.mutate('car.save',{data:{name:'Direct new car'}},{snapshot:false});assert.notEqual((saved as {queued?: boolean}).queued,true);assert.equal((await shared.catalogue()).total,2);
  club.enable('Home again','another password',false);assert.notEqual(store.data.club!.id,identity.clubId);assert.equal(store.data.club!.proposals.length,0); // !: the fixture has these
 }finally{await shared.close();}
});

test('failed backup and stale confirmation keep dealership metadata and reject unsafe removal',async (t)=>{
 const {store,network,club,input}=await fixture(t,true),backup=club.backupAsync.bind(club),before=input();club.backupAsync=async()=>{throw Error('Backup disk full');};await assert.rejects(club.disableAsync(before),/disk full/);assert.equal(store.data.club!.id,before.clubId);assert(network.server);club.backupAsync=backup; // !: the fixture has these
 store.mutate('car.save',{data:{name:'Changed meanwhile'}});await assert.rejects(club.disableAsync(before),/changed/);assert.equal(store.data.club!.id,before.clubId); // !: the fixture has these
 const fresh=input();await assert.rejects(club.disableAsync({...fresh,recoveryId:'old-generation'}),/restored/);club.active=true;await assert.rejects(club.disableAsync(fresh),/original local/);club.active=false;
 club.backupAsync=async(...args: Parameters<typeof backup>)=>{const result=await backup(...args);store.mutate('car.save',{data:{name:'Saved during backup'}});return result;};await assert.rejects(club.disableAsync(fresh),/changed/);assert.equal(store.data.club!.id,before.clubId); // !: the fixture has these
});

test('an original library restored without its old device ownership can still exit Dealership Mode',async (t)=>{
 const {store,club,input}=await fixture(t);club.device.coordinator='old-device';assert.equal(club.coordinator,false);await club.disableAsync(input());assert.equal(store.data.club,null);
});

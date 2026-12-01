// Explicit legacy proposals remain supported; routine-save policy is covered in routine-dealership.test.cjs.
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),os: typeof import('node:os')=require('node:os'),path: typeof import('node:path')=require('node:path');
const {Store,migrate}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),{Network}: import('../src/network.cjs').NetworkApi=require('../src/network.cjs'),{Club}: import('../src/club.cjs').ClubApi=require('../src/club.cjs'),M: import('../src/club-model.cjs').ClubModelApi=require('../src/club-model.cjs');
/** timing-fixtures.cjs is plain JS: its states widen to string, so its payloads are typed here. */
type TimingFixtures=ReturnType<typeof import('./support/timing-fixtures.cjs').fixtures>&Record<'normal'|'multi'|'endurance'|'correction'|'withdrawal',import('../types/any-src-services.js').TimingPayload>;
type Change={field: string; before: unknown; after: unknown};
/** What Club.preview returns (src types it Record<string, unknown>). */
type Preview={token: string; error: string; conflict: boolean; changes: Change[]};
/** A store whose collection is a club's: each test enables or joins the club before reading data.club. */
type ClubStore=import('../types/any-tests-a.js').Store&{file: string; data: import('../types/domain.js').Collection&{club: import('../types/domain.js').Club}};
type ClubInstance=InstanceType<import('../src/club.cjs').ClubApi['Club']>;
interface Instance{dir: string; store: ClubStore; net: import('../types/any-tests-a.js').Network; club: ClubInstance; address?: string}
function fixture(t: import('node:test').TestContext): (name: string)=>Instance{const root=fs.mkdtempSync(path.join(os.tmpdir(),'paddock-club-'));const instances: Instance[]=[];t.after(async()=>{for(const x of instances){x.club.close();await x.net.stop();x.net.close();}fs.rmSync(root,{recursive:true,force:true});});return function instance(name: string): Instance{const dir=path.join(root,name),store=new Store(path.join(dir,'database.json'));store.mutate('car.save',{data:{name:name+' car',technical:{motor:'21.5k'}}});const net=new Network(store),club=new Club(store,net,dir);const out={dir,store,net,club} as Instance;instances.push(out);return out;};}
async function host(t: import('node:test').TestContext): Promise<{h: Instance; make: (name: string)=>Instance}>{const make=fixture(t),h=make('Club');h.club.enable('Club PC','Club test password');await h.net.start();h.address='127.0.0.1:'+h.net.port;return {h,make};}
async function join(h: Instance,c: Instance): Promise<void>{await c.club.connect({address:h.address,code:h.net.clubCode,name:'Laptop'});}
test('Dealership passwords survive hosting and app restarts without entering replicated data',async (t)=>{
 const {h}=await host(t);h.club.setPassword('4321');const permissions={browse:true,submit:true,timingResults:true,club:true};
 assert.deepEqual(h.net.access('4321'),permissions);assert.equal(h.net.code,'');assert.equal(h.net.browseCode,'');assert.equal(h.net.timingCode,'');
 assert.throws(()=>h.net.controls({rotate:true}),/Dealership/);assert.throws(()=>h.net.controls({allowSubmissions:false}),/Dealership/);
 await h.net.stop();await h.net.start();assert.deepEqual(h.net.access('4321'),permissions);
 await h.net.stop();h.club.close();h.net.close();h.store=new Store(h.store.file) as ClubStore;h.net=new Network(h.store);h.club=new Club(h.store,h.net,h.dir);await h.net.start();
 assert.deepEqual(h.net.access('4321'),permissions);assert.equal(h.club.status().password,'4321');
 assert.ok(!JSON.stringify(M.shared(h.store.data)).includes('4321'));assert.ok(!JSON.stringify(h.store.snapshot()).includes('4321'));
});
test('password changes are validated and durably saved before changing live access',async (t)=>{
 const {h}=await host(t),old=h.net.clubCode,before=fs.readFileSync(h.club.file,'utf8');
 for(const password of ['', 'abc',' bad','bad ','bad\nword','x'.repeat(129)])assert.throws(()=>h.club.setPassword(password),/password/);
 const save=h.club.saveDevice.bind(h.club);h.club.saveDevice=()=>{throw Error('disk full');};assert.throws(()=>h.club.setPassword('4321'),/disk full/);h.club.saveDevice=save;
 assert.ok(h.net.access(old));assert.equal(h.net.access('4321'),null);assert.equal(fs.readFileSync(h.club.file,'utf8'),before);
 h.club.setPassword('4321');assert.equal(h.net.access(old),null);assert.ok(h.net.access('4321'));
});
async function until(fn: ()=>unknown): Promise<void>{for(let n=0;n<150;n++){if(fn())return;await new Promise<void>(r=>setTimeout(r,20));}assert.fail('Expected club state was not reached');}
function approve(c: ClubInstance,id: string,confirmConflict=false): void{const p=c.preview(id) as Preview;c.review({id,token:p.token,decision:'accept',confirmConflict});}

test('incoming stock overrides on the dealership persist and replicate returned stock and selected specifications',async (t)=>{
 const {h,make}=await host(t),carId=h.store.data.cars[0].id;
 const partId=h.store.mutate('part.save',{data:{name:'Original tyres',quantity:6,tracking:'quantity',category:'Tyres'}}).result;
 h.store.mutate('part.install',{carId,partId,quantity:2,field:'rearTyres'});
 const pack=(require('../src/store.cjs') as import('../src/store.cjs').StoreApi).makePackage(h.store.data,[carId]);pack.cars[0].technical={rearTyres:'Imported tyres',motor:'Unselected motor'};
 const id=h.store.mutate('submission.add',{package:pack}).result,a=make('Stock laptop');await join(h,a);
 await h.club.propose('submission.review',{id,carId,decision:'accept',revision:h.store.data.cars[0].revision,fields:['technical.rearTyres'],stockOverrides:['rearTyres']});
 await until(()=>a.club.cache.data.cars[0].technical.rearTyres==='Imported tyres');
 const saved=new Store(h.store.file).data;assert.equal(saved.cars[0].technical.motor,'21.5k');assert.equal(saved.installations.filter((i: import('../types/domain.js').Installation)=>!i.removed).length,0);assert.equal(saved.parts.find((p: import('../types/domain.js').Part)=>p.sourcePartId===partId)!.quantity,2);assert.deepEqual(a.club.cache.data.parts,saved.parts);assert.deepEqual(a.club.cache.data.installations,saved.installations); // !: the fixture has these
});
test('schema 10 migrates safely; club proposals remain private in public exports',()=>{const old=new Store().snapshot();old.schema=10;delete (old as Partial<typeof old>).club /* an old collection has no club */;const next=migrate(old);assert.equal(next.schema,11);assert.equal(next.club,null);assert.equal(old.club,undefined);});
test('dealership computer edits queue; approval is atomic, durable and cannot be replayed',async (t)=>{const {h}=await host(t),id=h.store.data.cars[0].id;const result=await h.club.propose('car.save',{id,revision:1,data:{technical:{motor:'25k'}}});assert.equal((result as {queued?: boolean}).queued,true);assert.equal(h.store.data.cars[0].technical.motor,'21.5k');const q=h.store.data.club.proposals[0];approve(h.club,q.id);assert.equal(h.store.data.cars[0].technical.motor,'25k');assert.equal(new Store(h.store.file).data.club!.proposals[0].status,'accepted');assert.throws(()=>approve(h.club,q.id),/already/);}); // !: the fixture has these

test('research approvals persist and replicate classification and uncertainty without resending photos',async (t)=>{
 const {h,make}=await host(t),id=h.store.data.cars[0].id;
 const photo={id:'reference',name:'Reference',data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1kAAAAASUVORK5CYII=',caption:'',sourceUrl:''};
 h.store.mutate('car.save',{id,revision:1,data:{realHistory:{photos:[photo]}}} as import('../types/mutate.js').MutatePayload<'car.save'> /* src type lacks revision */);
 const a=make('Research laptop');await join(h,a);const c=a.club.cache.data.cars[0],research=require('../renderer/history-research-model.js');
 const history=research.textHistory(c.realHistory);Object.assign(history,{classification:'Real Racing Car',team:'Team',sources:[{title:'Race',url:'https://example.org'}],evidence:[{field:'team',method:'external-file',sourceUrls:['https://example.org'],uncertainty:'Check spelling'}]});
 await a.club.propose('car.save',{id,revision:c.revision,data:{realHistory:history}});const q=h.store.data.club.proposals[0];assert.equal((q.payload!.data as {realHistory: {photos?: unknown}}).realHistory.photos,undefined);assert.ok((h.club.preview(q.id) as Preview).changes.some((r: Change)=>r.field.endsWith('classification')&&r.after==='Real Racing Car'));approve(h.club,q.id); // !: the fixture has these
 await until(()=>a.club.cache.data.cars[0].realHistory!.classification==='Real Racing Car');const saved=new Store(h.store.file).data.cars[0].realHistory!/* the fixture has it */;assert.deepEqual(saved.photos,[photo]);assert.equal((saved.evidence as {uncertainty: string}[])[0].uncertainty,'Check spelling');assert.deepEqual(a.club.cache.data.cars[0].realHistory,saved); // !: the fixture has these
});
test('simultaneous edits need a new current comparison and explicit conflict confirmation',async (t)=>{const {h}=await host(t),id=h.store.data.cars[0].id;await h.club.propose('car.save',{id,revision:1,data:{technical:{motor:'25k'}}});const a=h.store.data.club.proposals[0].id;await h.club.propose('car.save',{id,revision:1,data:{technical:{motor:'30k'}}});const b=h.store.data.club.proposals[0].id,old=h.club.preview(b) as Preview;approve(h.club,a);assert.throws(()=>h.club.review({id:b,token:old.token,decision:'accept',confirmConflict:true}),/changed again/);const p=h.club.preview(b) as Preview;assert.equal(p.conflict,true);assert.ok(p.changes.some((r: Change)=>r.before==='25k'&&r.after==='30k'));assert.throws(()=>approve(h.club,b),/confirm/);approve(h.club,b,true);assert.equal(h.store.data.cars[0].technical.motor,'30k');});
test('approval revalidates stock and never partially installs unavailable inventory',async (t)=>{const {h}=await host(t);h.store.mutate('part.save',{data:{name:'Only motor',quantity:1,tracking:'quantity'}});h.store.mutate('car.save',{data:{name:'Second'}});const partId=h.store.data.parts[0].id;for(const c of h.store.data.cars)await h.club.propose('part.install',{carId:c.id,partId,quantity:1,field:'motor'});const [a,b]=h.store.data.club.proposals;approve(h.club,a.id);const before=h.store.snapshot(),p=h.club.preview(b.id) as Preview;assert.match(p.error,/stock|quantity/i);assert.throws(()=>approve(h.club,b.id,true),/stock|quantity/i);assert.deepEqual(h.store.data,before);});
test('save failure leaves proposal pending and car unchanged',async (t)=>{const {h}=await host(t);await h.club.propose('car.save',{id:h.store.data.cars[0].id,revision:1,data:{name:'Changed'}});const before=h.store.snapshot(),save=h.store.persist;h.store.persist=()=>{throw Error('disk full');};assert.throws(()=>approve(h.club,h.store.data.club.proposals[0].id),/disk full/);assert.deepEqual(h.store.data,before);h.store.persist=save;});
test('three computers share approved changes by push; personal collections remain separate',async (t)=>{const {h,make}=await host(t),a=make('Personal'),b=make('Laptop');const personal=a.store.snapshot();await join(h,a);await join(h,b);assert.equal(a.club.state,'connected');assert.equal(a.club.cache.data.club!.replica,true);assert.equal(a.club.cache.data.timing.key,null);const n=h.store.data.catalogueRevision;assert.equal(a.club.cache.data.catalogueRevision,n);const id=a.club.cache.data.cars[0].id;await a.club.propose('car.save',{id,revision:1,data:{name:'Shared Lexus'}});await until(()=>b.club.cache.data.club!.proposals.length===1);assert.equal(b.club.cache.data.catalogueRevision,n);assert.equal(b.club.cache.data.cars[0].name,'Club car');approve(h.club,h.store.data.club.proposals[0].id);await until(()=>b.club.cache.data.cars[0].name==='Shared Lexus');await until(()=>a.club.cache.data.cars[0].name==='Shared Lexus');assert.equal(h.store.data.catalogueRevision,n+1);assert.equal(a.club.cache.data.catalogueRevision,n+1);assert.equal(b.club.cache.data.catalogueRevision,n+1);assert.deepEqual(a.store.data,personal);assert.throws(()=>a.club.assertHost(),/cannot host/);assert.throws(()=>a.club.preview(h.store.data.club.proposals[0].id),/dealership computer/);}); // !: the fixture has these
test('outdated reconnect requires confirmed replacement with a recoverable backup',async (t)=>{const {h,make}=await host(t),a=make('Personal');await join(h,a);a.club.disconnect();const old=a.club.cache.snapshot();h.store.mutate('car.save',{id:h.store.data.cars[0].id,revision:1,data:{name:'Latest'}} as import('../types/mutate.js').MutatePayload<'car.save'> /* src type lacks revision */);h.store.replace(h.store.snapshot());await join(h,a);assert.equal(a.club.state,'outdated');assert.deepEqual(a.club.cache.data,old);await assert.rejects(a.club.propose('car.save',{data:{name:'Offline'}}),/out of date/);await assert.rejects(a.club.update(old.revision),/changed/);await a.club.update(h.store.data.revision);assert.equal(a.club.cache.data.cars[0].name,'Latest');const stage=path.join(a.dir,'verify-backup.sqlite');(require('../src/portable-backup.cjs') as import('../src/portable-backup.cjs').PortableBackupApi).stageBackup(a.club.backupPath!/* the replacement made a backup */,stage);assert.deepEqual(new Store(stage).data,old);assert.equal(a.store.data.cars[0].name,'Personal car');});
test('Dealership password, database identity and Origin checks protect private snapshots',async (t)=>{const {h}=await host(t);async function get(code: string,headers={}): Promise<Response>{return fetch('http://'+h.address+'/v1/club/snapshot',{headers:{Authorization:'Bearer '+code,'X-SlotForge-Database':h.store.data.id,...headers}});}assert.equal((await get(h.net.code)).status,401);assert.equal((await get(h.net.browseCode)).status,401);assert.equal((await get(h.net.timingCode!)).status,401);assert.equal((await get(h.net.clubCode!,{'X-SlotForge-Database':'wrong'})).status,409);assert.equal((await get(h.net.clubCode!,{Origin:'http://example.test'})).status,403);const data=await (await get(h.net.clubCode!)).json();assert.equal(data.id,h.store.data.id);assert.equal(data.timing.key,null);}); // !: the host is running, so it has its codes
test('uncertain delivery retries the same durable proposal without duplicates across restart',async (t)=>{const {h,make}=await host(t),a=make('Personal');await join(h,a);const request=a.club.request.bind(a.club);a.club.request=async(route,body)=>{const r=await request(route,body);if(route.endsWith('/proposals'))throw Error('lost acknowledgement');return r;};await a.club.propose('car.save',{id:a.club.cache.data.cars[0].id,revision:1,data:{name:'Once'}});assert.equal(a.club.device.outbox.length,1);assert.equal(h.store.data.club.proposals.length,1);const saved=readOutbox(a);assert.equal(saved.length,1);a.club.request=request;await a.club.sendOutbox();assert.equal(a.club.device.outbox.length,0);assert.equal(h.store.data.club.proposals.length,1);const input=saved[0];const original=h.club.receive(input);assert.equal((original as {duplicate?: boolean}).duplicate,true);assert.throws(()=>h.club.receive({...input,device:'Other'}),/different content/);approve(h.club,input.id);assert.equal(h.club.receive(input).status,'accepted');assert.equal(new Store(h.store.file).data.club!.proposals[0].status,'accepted');}); // !: the fixture has these
function readOutbox(a: Instance): Parameters<ClubInstance['receive']>[0][]{return JSON.parse(fs.readFileSync(a.club.file)).outbox;}

test('approving an already received car package still advances and replicates the review decision',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);
 const donor=new Store(),id=donor.mutate('car.save',{data:{name:'Imported once'}}).result;
 const pack=(require('../src/store.cjs') as import('../src/store.cjs').StoreApi).makePackage(donor.data,[id]);
 await h.club.propose('submission.add',{package:pack});await h.club.propose('submission.add',{package:pack});
 const [first,second]=h.store.data.club.proposals;approve(h.club,first.id);
 const revision=h.store.data.revision;approve(h.club,second.id,true);
 assert.equal(h.store.data.revision,revision+1);assert.equal(h.store.data.submissions.length,1);
 await until(()=>a.club.cache.data.club!.proposals.every((p: {status: string})=>p.status==='accepted')); // !: the fixture has these
 assert.equal(new Store(h.store.file).data.revision,h.store.data.revision);
});

test('failed outbox saves cannot enqueue an unpersisted proposal or forget an acknowledged one',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);
 const save=a.club.saveDevice.bind(a.club);a.club.saveDevice=()=>{throw Error('disk full');};
 await assert.rejects(a.club.propose('car.save',{data:{name:'Not durable'}}),/disk full/);
 assert.equal(a.club.device.outbox.length,0);assert.equal(h.store.data.club.proposals.length,0);
 a.club.saveDevice=save;const request=a.club.request.bind(a.club);
 a.club.request=async()=>{throw Error('offline');};await a.club.propose('car.save',{data:{name:'Keep retry'}});
 assert.equal(readOutbox(a).length,1);a.club.request=request;a.club.saveDevice=()=>{throw Error('disk full');};
 await a.club.sendOutbox();assert.equal(h.store.data.club.proposals.length,1);
 assert.equal(a.club.device.outbox.length,1);assert.equal(readOutbox(a).length,1);
 a.club.saveDevice=save;await a.club.sendOutbox();assert.equal(a.club.device.outbox.length,0);assert.equal(h.store.data.club.proposals.length,1);
});

test('an unrelated or malformed successful response cannot acknowledge an outbox proposal',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);const request=a.club.request.bind(a.club);
 a.club.request=async()=>({});await a.club.propose('car.save',{data:{name:'Needs receipt'}});
 assert.equal(a.club.device.outbox.length,1);
 for(const reply of [{id:'wrong',status:'pending'},{id:a.club.device.outbox[0].id,status:'unknown'}]){
  a.club.request=async()=>reply;await a.club.sendOutbox();assert.equal(a.club.device.outbox.length,1);
 }
 a.club.request=request;await a.club.sendOutbox();assert.equal(a.club.device.outbox.length,0);
});

test('quiet reconnection notifies the UI and clears the old connection error',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);a.club.disconnect();
 a.club.lastError='Temporary network failure';const states: ReturnType<ClubInstance['status']>[]=[];a.club.notify=()=>states.push(a.club.status());
 await a.club.reconnect();assert.equal(a.club.state,'connected');assert.equal(a.club.lastError,'');
 assert.ok(states.some(s=>s.state==='connected'&&!s.lastError));
});

test('a failed initial snapshot does not strand the computer paired with an unusable dealership',async (t)=>{
 const {h,make}=await host(t),a=make('Personal'),before=structuredClone(a.club.device),request=a.club.request.bind(a.club);
 a.club.request=async()=>{throw Error('Snapshot interrupted');};
 await assert.rejects(join(h,a),/Snapshot interrupted/);
 assert.deepEqual(a.club.device,before);assert.deepEqual(JSON.parse(fs.readFileSync(a.club.file)),before);
 assert.equal(a.club.active,false);assert.equal(a.club.code,undefined);
 a.club.request=request;await join(h,a);assert.equal(a.club.state,'connected');
});

test('a failed explicit outbox discard keeps the retry list in memory and on disk',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);
 a.club.request=async()=>{throw Error('offline');};await a.club.propose('car.save',{data:{name:'Retain on failure'}});
 a.club.saveDevice=()=>{throw Error('disk full');};assert.throws(()=>a.club.discardOutbox(),/disk full/);
 assert.equal(a.club.device.outbox.length,1);assert.equal(readOutbox(a).length,1);
 assert.equal(JSON.parse(fs.readFileSync(a.club.backupPath!/* the club made a backup */)).proposals.length,1);
});

test('failed first-copy persistence does not remember a new pairing over an old leftover copy',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);
 const persist=a.club.cache.persist.bind(a.club.cache),persistAsync=a.club.cache.persistAsync.bind(a.club.cache);a.club.cache.persist=()=>{throw Error('copy locked');};a.club.cache.persistAsync=async()=>{throw Error('copy locked');};
 a.club.leave();assert.equal(a.club.device.pair,null);const before=fs.readFileSync(a.club.file,'utf8');
 const other=make('Other');other.club.enable('Other dealership','Other password');await other.net.start();other.address='127.0.0.1:'+other.net.port;
 await assert.rejects(join(other,a),/copy locked/);
 assert.equal(a.club.device.pair,null);assert.equal(a.club.active,false);assert.equal(fs.readFileSync(a.club.file,'utf8'),before);
 a.club.cache.persist=persist;a.club.cache.persistAsync=persistAsync;await join(other,a);assert.equal(a.club.cache.data.id,other.store.data.id);assert.equal(a.club.state,'connected');
});

test('failed password persistence on reconnect preserves the existing connection and credential',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);await until(()=>h.club.clients.size===1);
 const save=a.club.saveDevice.bind(a.club),oldAbort=a.club.abort!/* connected */,before=fs.readFileSync(a.club.file,'utf8');
 a.club.saveDevice=()=>{throw Error('settings locked');};await assert.rejects(join(h,a),/settings locked/);
 assert.equal(a.club.state,'connected');assert.equal(a.club.abort,oldAbort);assert.equal(oldAbort.signal.aborted,false);assert.equal(fs.readFileSync(a.club.file,'utf8'),before);
 a.club.saveDevice=save;
});

test('corrected Timing payloads with reordered JSON fields replicate without digest failures',async (t)=>{
 const {h,make}=await host(t),f=(require('./support/timing-fixtures.cjs') as typeof import('./support/timing-fixtures.cjs')).fixtures() as TimingFixtures,timing: import('../src/timing-integration.cjs').TimingIntegrationApi=require('../src/timing-integration.cjs');
 h.store.replace({...f.store.snapshot(),club:h.store.data.club});timing.receive(h.store,f.normal);
 const a=make('Personal');await join(h,a);
 f.correction.track=Object.fromEntries(Object.entries(f.correction.track).reverse()) as typeof f.correction.track;
 f.correction.participants[0]=Object.fromEntries(Object.entries(f.correction.participants[0]).reverse()) as typeof f.correction.participants[0];
 timing.receive(h.store,f.correction);await until(()=>a.club.cache.data.revision===h.store.data.revision);
 assert.equal(a.club.state,'connected');assert.equal(a.club.lastError,'');assert.equal(M.hash(a.club.cache.data),M.hash(M.shared(h.store.data)));
});

test('leaving stays paired on a settings save failure and handles a failed copy cleanup safely',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);
 const save=a.club.saveDevice.bind(a.club),pair=structuredClone(a.club.device.pair);
 a.club.saveDevice=()=>{throw Error('disk full');};assert.throws(()=>a.club.leave(),/disk full/);
 assert.deepEqual(a.club.device.pair,pair);assert.equal(a.club.active,true);
 a.club.saveDevice=save;const persist=a.club.cache.persist.bind(a.club.cache);
 a.club.cache.persist=()=>{throw Error('copy locked');};a.club.leave();
 assert.equal(a.club.active,false);assert.equal(a.club.device.pair,null);assert.equal(a.club.status().hasCopy,false);
 assert.equal(JSON.parse(fs.readFileSync(a.club.file)).pair,null);assert.match(a.club.lastError!/* the failure was recorded */,/copy locked/);
 a.club.cache.persist=persist;
 const other=make('Other dealership');other.club.enable('Other','Club test password');await other.net.start();other.address='127.0.0.1:'+other.net.port;
 await join(other,a);assert.equal(a.club.cache.data.id,other.store.data.id);assert.equal(a.club.state,'connected');
});
test('small text deltas do not resend an unchanged photograph and reject unsafe paths',()=>{const a={revision:1,cars:[{name:'Old',picture:'data:image/jpeg;base64,'+'A'.repeat(100000)}]},b=structuredClone(a);b.revision=2;b.cars[0].name='New';const delta=M.delta(a,b);assert.ok(JSON.stringify(delta).length<300);assert.deepEqual(M.apply(a,delta),b);assert.throws(()=>M.apply(a,[{path:['__proto__','polluted'],value:true}]),/key/);});
test('outdated copies cannot re-host even if restored as a local database',async (t)=>{const {h,make}=await host(t),a=make('Personal');await join(h,a);const db=a.club.cache.snapshot();a.club.active=false;a.store.replace(db);a.club.device.coordinator=db.club!.id;assert.equal(a.club.coordinator,false);await assert.rejects(a.net.start(),/cannot host/);}); // !: the fixture has these


test('complete car forms keep only changed fields and omit unchanged photographs',async (t)=>{
 const {h}=await host(t),car=h.store.data.cars[0];car.picture='data:image/png;base64,iVBORw0KGgo=';
 const full={name:car.name,picture:car.picture,technical:{...car.technical,gear:'27'}};
 await h.club.propose('car.save',{id:car.id,revision:car.revision,data:full});
 const proposal=h.store.data.club.proposals[0];assert.deepEqual(proposal.payload!.data,{technical:{gear:'27'}}); // !: the fixture has these
 h.store.mutate('car.save',{id:car.id,revision:car.revision,data:{name:'Latest name'}} as import('../types/mutate.js').MutatePayload<'car.save'> /* src type lacks revision */);approve(h.club,proposal.id,true);
 assert.equal(h.store.data.cars[0].name,'Latest name');assert.equal(h.store.data.cars[0].technical.gear,'27');
});

test('record insertion does not resend attachments in older review items',()=>{
 const a: {revision: number; items: Record<string, string>[]}={revision:1,items:[{id:'old',picture:'data:'+ 'A'.repeat(100000),status:'pending'}]},b=structuredClone(a);
 b.revision++;b.items.unshift({id:'new',name:'Small proposal'});
 const changes=M.delta(a,b);assert.ok(JSON.stringify(changes).length<400);assert.deepEqual(M.apply(a,changes),b);
 b.items[1].status='accepted';const again=M.delta(M.apply(a,changes),b);assert.ok(JSON.stringify(again).length<400);assert.deepEqual(M.apply(M.apply(a,changes),again),b);
 b.items.reverse();assert.deepEqual(M.apply(a,M.delta(a,b)),b);b.items=[];assert.deepEqual(M.apply(a,M.delta(a,b)),b);
});

test('an older queued push is ignored after catching up to a newer revision',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);a.club.abort!.abort();clearTimeout(a.club.watchdog); // !: the fixture has these
 h.store.mutate('car.save',{data:{name:'Second'}});const first=h.store.data.revision;
 h.store.mutate('car.save',{data:{name:'Third'}});await a.club.catchUp(first);await a.club.catchUp(first);
 assert.equal(a.club.state,'connected');assert.equal(a.club.cache.data.revision,h.store.data.revision);
});

test('full refresh invalidates an in-flight delta before replacing the cache',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);a.club.abort!.abort();clearTimeout(a.club.watchdog); // !: the fixture has these
 h.store.mutate('car.save',{data:{name:'Second'}});
 const request=a.club.request.bind(a.club);let release: ()=>void,entered: ()=>void;const ready=new Promise<void>(r=>entered=r);
 a.club.request=async(route,body)=>{const value=await request(route,body);if(route.includes('/changes')){entered();await new Promise<void>(r=>release=r);}return value;};
 const caught=a.club.catchUp(h.store.data.revision);await ready;
 h.store.mutate('car.save',{data:{name:'Third'}});await a.club.update(h.store.data.revision);release!();await caught;
 assert.equal(a.club.cache.data.revision,h.store.data.revision);assert.equal(a.club.cache.data.cars.length,3);
});

test('club copy and unsent outbox survive an app restart with the remembered password',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);
 const request=a.club.request.bind(a.club);a.club.request=async(route,body)=>{const value=await request(route,body);if(route.endsWith('/proposals'))throw Error('lost response');return value;};
 await a.club.propose('car.save',{id:a.club.cache.data.cars[0].id,revision:1,data:{name:'Retry after restart'}});
 a.club.close();a.club=new Club(a.store,a.net,a.dir);assert.equal(a.club.device.outbox.length,1);assert.equal(a.club.code,h.net.clubCode);
 assert.equal(a.club.device.pair!.password,h.net.clubCode);assert.equal(a.club.active,false); // !: the fixture has these
 a.club.switch(true);assert.equal(a.club.state,'offline');await a.club.connect({address:h.address,name:'Laptop'});await a.club.sendOutbox();assert.equal(h.store.data.club.proposals.length,1);
 assert.equal(a.club.device.outbox.length,0);
});

test('discarding unsent proposals saves a recovery copy without withdrawing a received proposal',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);const request=a.club.request.bind(a.club);
 a.club.request=async(route,body)=>{const r=await request(route,body);if(route.endsWith('/proposals'))throw Error('lost response');return r;};
 await a.club.propose('car.save',{data:{name:'Possibly received'}});assert.throws(()=>a.club.leave(),/Retry/);
 a.club.discardOutbox();assert.equal(JSON.parse(fs.readFileSync(a.club.backupPath!/* discarding made a backup */)).proposals.length,1);assert.equal(h.store.data.club.proposals[0].status,'pending');
 a.club.leave();assert.equal(a.club.active,false);assert.equal(a.store.data.cars[0].name,'Personal car');
});

test('Timing sessions remain readable in protected copies without leaking the capture signing key',async (t)=>{
 const {fixtures}: typeof import('./support/timing-fixtures.cjs')=require('./support/timing-fixtures.cjs'),timing: import('../src/timing-integration.cjs').TimingIntegrationApi=require('../src/timing-integration.cjs');
 const {h,make}=await host(t),f=fixtures() as TimingFixtures;h.store.replace({...f.store.snapshot(),club:h.store.data.club});h.address='127.0.0.1:'+h.net.port;
 timing.receive(h.store,f.normal);const a=make('Personal');await join(h,a);
 assert.equal(a.club.cache.data.timing.sessions.length,1);assert.equal(a.club.cache.data.timing.key,null);
 assert.ok(!JSON.stringify(a.club.cache.data).includes(h.store.data.timing.key!/* the fixture has a timing key */));
 assert.equal(new Store(a.club.cache.file).data.timing.sessions.length,1);
 const exported=(require('../src/store.cjs') as import('../src/store.cjs').StoreApi).makePackage(h.store.data,['car-a']);assert.equal((exported as {club?: unknown}).club,undefined);
 const response=await fetch('http://'+h.address+'/v1/collection',{headers:{Authorization:'Bearer '+h.net.clubCode}});assert.equal(response.status,200);const publicData=await response.json();assert.equal(publicData.club,undefined);assert.equal(publicData.cars[0].owner,undefined);assert.equal(publicData.timing,undefined);
});

test('changing the Dealership password revokes old access and malformed proposals never alter records',async (t)=>{
 const {h}=await host(t),before=h.store.snapshot(),base='http://'+h.address;
 const headers={Authorization:'Bearer '+h.net.clubCode,'X-SlotForge-Database':h.store.data.id,'Content-Type':'application/json'};
 for(const body of ['{',JSON.stringify({action:'car.save',payload:{}})]){const r=await fetch(base+'/v1/club/proposals',{method:'POST',headers,body});assert.equal(r.status,400);}
 assert.deepEqual(h.store.data,before);const oldCode=h.net.clubCode;h.club.setPassword('new club password');
 assert.equal((await fetch(base+'/v1/club/snapshot',{headers})).status,401);assert.deepEqual(h.net.access(h.net.clubCode),{browse:true,submit:true,timingResults:true,club:true});assert.equal(h.net.access(oldCode),null);
});

test('password rotation closes existing push streams and reconnect remembers the replacement',async (t)=>{
 const {h,make}=await host(t),a=make('Personal');await join(h,a);await until(()=>h.club.clients.size===1);
 const revision=a.club.cache.data.revision;h.club.setPassword('new dealership password');await until(()=>a.club.state==='offline');
 h.store.mutate('car.save',{data:{name:'After password rotation'}});
 assert.equal(a.club.cache.data.revision,revision);assert.equal(h.club.clients.size,0);
 await join(h,a);assert.equal(a.club.state,'connected');assert.equal(a.club.device.pair!.password,'new dealership password'); // !: the fixture has these
 await a.club.update(h.store.data.revision);assert.equal(a.club.state,'connected');
 assert.equal(JSON.parse(fs.readFileSync(a.club.file)).pair.password,'new dealership password');
 a.club.discardOutbox();assert.equal(JSON.parse(fs.readFileSync(a.club.backupPath!/* discarding made a backup */)).pair.password,undefined);
});

test('metadata review baselines negotiate explicitly and legacy pending reviews remain overridable',async (t)=>{
 const {h,make}=await host(t),a=make('Baseline laptop');await join(h,a);assert.equal(a.club.device.pair!.reviewBaseline,1); // !: the fixture has these
 await a.club.propose('work.add',{carId:a.club.cache.data.cars[0].id,type:'maintenance',title:'Negotiated baseline'},{snapshot:false});const proposal=h.store.data.club.proposals[0];assert.equal(proposal.baselineVersion,1);assert.equal(h.club.preview(proposal.id).conflict,false);approve(h.club,proposal.id);
 const input={id:'legacy-pending',databaseId:h.store.data.id,clubId:h.store.data.club.id,sourceId:'old-laptop',device:'Old laptop',action:'work.add',payload:{carId:h.store.data.cars[0].id,type:'maintenance',title:'Legacy work'},base:M.digest(h.store.data),original:[]};h.club.receive(input);assert.equal(h.club.preview(input.id).conflict,false);
 const encoding: import('../src/json-encoding.cjs').JsonEncodingApi=require('../src/json-encoding.cjs'),size=encoding.byteLength;encoding.byteLength=(value: unknown,...rest: Parameters<typeof size> extends [unknown,...infer R]?R:never)=>value===h.store.data?221*1024*1024:size(value,...rest);try{const preview=h.club.preview(input.id) as Preview;assert.equal(preview.conflict,true);assert.equal(preview.error,'');assert.throws(()=>h.club.review({id:input.id,token:preview.token,decision:'accept'}),/confirm/);h.club.review({id:input.id,token:preview.token,decision:'accept',confirmConflict:true});assert.equal(h.store.data.club.proposals.find((p: {id: string})=>p.id===input.id)!.status,'accepted');}finally{encoding.byteLength=size;} // !: the fixture has these
 assert.throws(()=>M.command({...input,baselineVersion:2}),/baseline/i);
});

test('workshop category edits are reviewed, persisted and pushed without changing configuration',async (t)=>{
 const {h,make}=await host(t),carId=h.store.data.cars[0].id;
 const id=h.store.mutate('job.start',{revision:h.store.data.revision,kind:'general',carId,name:'Service',notes:'Plan',category:'maintenance'}).result;
 const a=make('Workshop laptop');await join(h,a);const before=h.store.snapshot().cars;
 await a.club.propose('job.edit',{id,revision:a.club.cache.data.revision,name:'Service',notes:'Plan',category:'motor'});
 assert.equal(h.store.data.jobs[0].category,'maintenance');const proposal=h.store.data.club.proposals[0];assert.ok((h.club.preview(proposal.id) as Preview).changes.some((r: Change)=>r.after==='motor'));approve(h.club,proposal.id);
 await until(()=>a.club.cache.data.jobs[0].category==='motor');assert.equal(new Store(h.store.file).data.jobs[0].category,'motor');assert.deepEqual(h.store.snapshot().cars,before);
});

test('guide uploads, metadata edits and removal are reviewed and replicated without changing personal libraries',async (t)=>{
 const {h,make}=await host(t),a=make('Guide laptop');await join(h,a);const personal=a.store.snapshot(),bytes=Buffer.from('%PDF-1.4\nManual\n%%EOF'),document={name:'manual.pdf',mime:'application/pdf',size:bytes.length,data:bytes.toString('base64')};
 await a.club.propose('guide.add',{revision:a.club.cache.data.revision,title:'Motor manual',carId:null,document});assert.equal(h.store.data.documents.length,0);approve(h.club,h.store.data.club.proposals[0].id);await until(()=>a.club.cache.data.documents.length===1);const id=h.store.data.documents[0].id;assert.equal(a.club.cache.data.documents[0].data,document.data);
 await a.club.propose('guide.edit',{id,revision:a.club.cache.data.revision,title:'Updated manual',carId:h.store.data.cars[0].id});approve(h.club,h.store.data.club.proposals[0].id);await until(()=>a.club.cache.data.documents[0].title==='Updated manual');assert.equal(h.store.data.documents[0].data,document.data);
 await a.club.propose('guide.remove',{id,revision:a.club.cache.data.revision});approve(h.club,h.store.data.club.proposals[0].id);await until(()=>a.club.cache.data.documents.length===0);assert.deepEqual(a.store.data,personal);
});

test('catalogue bulk deletion replicates through review and rejects stock acquired before approval',async (t)=>{
 const {h,make}=await host(t),partId=h.store.mutate('part.save',{data:{name:'Unused catalogue item',quantity:0,tracking:'quantity'}}).result,a=make('Catalogue laptop');await join(h,a);
 await a.club.propose('part.deleteMany',{ids:[partId],revision:a.club.cache.data.revision,confirmed:true});const first=h.store.data.club.proposals[0].id;h.store.mutate('part.save',{id:partId,revision:h.store.data.revision,data:{...h.store.data.parts[0],quantity:1}});assert.throws(()=>approve(h.club,first,true),/stock|linked/);assert.equal(h.store.data.parts[0].quantity,1);
 h.store.mutate('part.save',{id:partId,revision:h.store.data.revision,data:{...h.store.data.parts[0],quantity:0}});approve(h.club,first,true);await until(()=>a.club.cache.data.parts.length===0);assert.equal(new Store(h.store.file).data.parts.length,0);
});

test('permanent deletion requires review, returns stock and replicates the removed car',async (t)=>{
 const {h,make}=await host(t),id=h.store.data.cars[0].id,partId=h.store.mutate('part.save',{data:{name:'Motor',quantity:2,tracking:'quantity'}}).result;h.store.mutate('part.install',{carId:id,partId,quantity:1,field:'motor'});const a=make('Deletion laptop');await join(h,a);
 await a.club.propose('car.delete',{id,revision:a.club.cache.data.revision,confirmName:h.store.data.cars[0].name,confirmed:true});assert.equal(h.store.data.cars.length,1);const q=h.store.data.club.proposals[0];approve(h.club,q.id);await until(()=>a.club.cache.data.cars.length===0);assert.equal(h.store.data.installations.length,0);assert.equal(h.store.data.parts.reduce((n: number,p: import('../types/domain.js').Part)=>n+p.quantity,0),2);assert.equal(new Store(h.store.file).data.cars.length,0);assert.equal(a.store.data.cars.length,1);
});


test('reset stops a live dealership and retains a recoverable original identity',async (t)=>{
 const {h,make}=await host(t),a=make('Reset laptop');await join(h,a);const id=h.store.data.id,password=h.net.clubCode;
 const result=await (require('../src/collection-reset.cjs') as import('../src/collection-reset.cjs').CollectionReset).reset({store:h.store,club:h.club,network:h.net,backupJobs:{run:async(_action: string,source: string,dest: string,options: Record<string, unknown>)=>(require('../src/portable-backup.cjs') as import('../src/portable-backup.cjs').PortableBackupApi).exportBackup(source,dest,options)}},{databaseId:id,revision:h.store.data.revision,confirmation:'RESET'});
 assert.notEqual(h.store.data.id,id);assert.equal(h.store.data.club,null);assert.equal(h.net.server,null);assert.equal(h.net.access(password),null);assert.equal(h.club.coordinator,false);assert.equal(a.club.cache.data.id,id);assert.equal(a.club.cache.data.cars.length,1);assert.equal((require('../src/portable-backup.cjs') as import('../src/portable-backup.cjs').PortableBackupApi).verify(result.recovery).identity[0],id);
});


test('slotcar product research follows Dealership review and preserves current modifications',async (t)=>{
 const {h,make}=await host(t),id=h.store.data.cars[0].id;h.store.mutate('car.save',{id,revision:h.store.data.cars[0].revision,data:{maker:'Example Maker',reference:'SKU-1',scale:'1:32',technical:{motor:'Modified motor'}}} as import('../types/mutate.js').MutatePayload<'car.save'> /* src type lacks revision */);const a=make('Research laptop');await join(h,a);
 const model=require('../renderer/slotcar-research-model.js'),c=a.club.cache.data.cars[0],kit=model.kit(a.club.cache.data,c),url='https://example.org/SKU-1';kit.sources=[{title:'Product',url}];kit.identification={status:'exact',maker:c.maker,reference:c.reference,scale:c.scale,sourceUrls:[url],uncertainty:''};kit.research['factory.motor']={value:'Factory motor',sourceUrls:[url],uncertainty:'Original specification'};
 const preview=model.preview(kit,kit.target,c),data=model.patch(c,preview,[0]);await a.club.propose('car.save',{id,revision:c.revision,data});assert.equal(h.store.data.cars[0].factory.motor,undefined);approve(h.club,h.store.data.club.proposals[0].id);await until(()=>a.club.cache.data.cars[0].factory.motor==='Factory motor');assert.equal(h.store.data.cars[0].technical.motor,'Modified motor');assert.ok(new Store(h.store.file).data.cars[0].factory.technicalNotes!/* the fixture has it */.includes('https://example.org'));
});

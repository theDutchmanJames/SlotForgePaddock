'use strict';
const assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path'),os: typeof import('node:os')=require('node:os');
type MergeDb=import('../types/any-src-services.js').MergeDb;
/** The fixture collection with the shared-library records this step adds by hand (only the fields the merge reads). */
type Shared=import('../types/domain.js').Collection&{libraryOrigins?: object[]; libraryExtras?: object[]};
module.exports=async({win,store,js,wait,click,qa}: import('../types/any-tests-a.js').SmokeContext)=>{
 const {ipcMain}: typeof import('electron')=require('electron'),S: import('../src/car-merge-storage.cjs').CarMergeStorageApi=require('../src/car-merge-storage.cjs'),Service: import('../src/car-merge-review-service.cjs').CarMergeReviewServiceApi=require('../src/car-merge-review-service.cjs');
 const initialActivation=S.enabled();assert.equal(await js('mergeReviewAvailable'),initialActivation);
 await js("openReview('Incoming cars')");assert.equal(await js("document.body.textContent.includes('Car merges')"),initialActivation);
 const f=(require('./support/timing-fixtures.cjs') as typeof import('./support/timing-fixtures.cjs')).fixtures(),act=(a: import('../types/mutate.js').MutateAction,p: Record<string, unknown>)=>f.store.mutate(a,{revision:f.store.data.revision,...p},{snapshot:false}).result;
 const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
 act('car.save',{id:'car-a',revision:f.store.data.cars[0].revision,data:{name:'Duplicate GT3 <img src=x onerror="globalThis.mergeInjected=true">',reference:'NSR-TEST',picture:image,photos:[{id:'extra-photo',name:'Track photo',data:image}]}});
 act('car.save',{id:'car-b',revision:f.store.data.cars[1].revision,data:{name:'Main GT3',reference:'Keep this',picture:image}});
 const part=act('part.save',{data:{name:'Same physical motor',tracking:'quantity',quantity:2}});
 for(const carId of ['car-a','car-b'])act('part.install',{carId,partId:part,quantity:1,field:'motor'});
 const pdf=Buffer.from('%PDF-1.4\nTest preserved document\n%%EOF');act('document.add',{carId:'car-a',revision:f.store.data.cars[0].revision,document:{name:'Guide.pdf',mime:'application/pdf',size:pdf.length,data:pdf.toString('base64')},title:'Original guide'});
 const evidence: import('../src/shared-library-evidence.cjs').SharedLibraryEvidenceApi=require('../src/shared-library-evidence.cjs');
 (f.store.data as Shared).libraryOrigins=['car-a','car-b'].map(carId=>({id:'origin-'+carId,entity:'car',sourceId:'timing-ui',originalId:carId,carId}));
 (f.store.data as Shared).libraryExtras=['car-a','car-b'].map(carId=>({id:'extras-'+carId,namespace:'timing.carExtras',sourceId:'timing-ui',originalId:carId,revision:1,...evidence.encode({tyreCompound:carId==='car-a'?'SS':'M',damageFactor:carId==='car-a'?0:2})}));
 store.data=f.store.data;store.persist(store.data);await js('loadView()');
 const oldContext=process.env.NODE_TEST_CONTEXT;process.env.NODE_TEST_CONTEXT='merge-ui-qualification';
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'slotforge-merge-qualification-')),repo=S.openQualification(dir);repo.initialize(f.store.data as unknown as MergeDb /* initialize() adds the merge records */);const service=Service.qualification(dir);
 ipcMain.removeHandler('sf:car-merge');let loseSave=false;
 ipcMain.handle('sf:car-merge',async(event,q)=>{assert.equal(event.sender,win.webContents);try{if(q?.action==='status')return {ok:true,value:{enabled:true}};const value=await service.request(q);if(loseSave&&q.command?.action==='save'){loseSave=false;return {error:'Test lost acknowledgement; retry Save selections',code:'WRITE_UNCERTAIN'};}return {ok:true,value};}catch(e){return {error:(e as Error).message,code:(e as NodeJS.ErrnoException).code,definiteRejection:(e as NodeJS.ErrnoException).code!=='WRITE_UNCERTAIN'};}});
 const ready=()=>wait(`!!document.querySelector('.merge-dialog')&&document.querySelector('.merge-dialog').getAttribute('aria-busy')!=='true'`);
 const mc=async(a: string,key?: string)=>{await click(`.merge-dialog [data-merge="${a}"]${key!==undefined?'[data-key='+JSON.stringify(key)+']':''}`);await ready();};
 const set=async(selector: string,value: string|boolean)=>{await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(e.type==='checkbox')e.checked=${JSON.stringify(value)};else e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);await ready();};
 try{
  await js('initMergeReview()');await js("openReview('Car merges')");await click('[data-action="merge-hub"]');await ready();await mc('new');await mc('main','car-b');await mc('create','car-a');
  let proposal=repo.read().mergeProposals[0];assert.equal(proposal.status,'pending');assert.equal(repo.read().mergeArchives.length,0);assert.equal(await js('!!globalThis.mergeInjected'),false);
  assert.ok(await js(`document.querySelector('.merge-dialog').textContent.includes('Two parts occupy motor')`));
  await mc('select-all');assert.equal(await js("document.querySelectorAll('.merge-dialog [data-choice=fields]:not(:checked)').length"),0);await mc('next');assert.equal(await js("document.querySelectorAll('.merge-dialog [data-choice=fields]:not(:checked)').length"),0);await mc('select-none');await mc('prev');assert.equal(await js("document.querySelectorAll('.merge-dialog [data-choice=fields]:checked').length"),0);
  await set('.merge-dialog [data-choice="fields"][data-key=\'["reference"]\']',true);
  await mc('group','settings');
  assert.equal(await js('document.querySelectorAll(\'.merge-dialog [data-choice="settings"]\').length'),4);
  await set('.merge-dialog [data-choice="settings"][data-key=\'["timing-ui","damageFactor"]\']','["incoming","origin:car-a"]');
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  await new Promise(r=>setTimeout(r,200));
  fs.writeFileSync(path.join(qa,'merge-settings-dark.png'),(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG());
  await mc('group','photos');await mc('select-none');await mc('select-all');await set('.merge-dialog [data-choice="photos"][data-key="picture"]',false);await mc('photo','photo:extra-photo');await wait(`document.querySelector('.merge-media img')?.complete`);await click('.merge-media button');
  await mc('group','documents');await mc('document');await wait(`!!document.querySelector('.merge-media a[download="Guide.pdf"]')`);await click('.merge-media button');
  await mc('group','stock');const incoming=repo.read().installations.find((i: import('../types/domain.js').Installation)=>i.carId==='car-a'&&!i.removed)!/* fitted above */.id;
  await set(`.merge-dialog [data-choice="installation"][data-key="${incoming}"]`,'same');
  loseSave=true;await mc('save');assert.ok(await js(`document.querySelector('[data-merge-message]').textContent.includes('lost acknowledgement')`));await mc('save');
  proposal=repo.read().mergeProposals[0];assert.equal(proposal.revision,2);assert.equal(proposal.choices.photos.picture,false);assert.equal(proposal.choices.fields['["reference"]'],'take');
  await mc('close');await wait(`!document.querySelector('.merge-dialog').open`);await click('[data-action="merge-hub"]');await ready();await mc('inspect',proposal.id);
  assert.equal(await js(`Array.from(document.querySelectorAll('.merge-dialog [data-choice="fields"]')).find(e=>e.dataset.key===JSON.stringify(['reference'])).checked`),true);
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await new Promise(r=>setTimeout(r,150));
  fs.writeFileSync(path.join(qa,'merge-review-dark.png'),(await win.webContents.capturePage()).toPNG());
  await js("document.documentElement.dataset.theme='ocean';document.documentElement.dataset.tone='light'");fs.writeFileSync(path.join(qa,'merge-review-light.png'),(await win.webContents.capturePage()).toPNG());await js("document.documentElement.dataset.theme='dark';document.documentElement.dataset.tone='dark'");
  await set('.merge-dialog [data-choice="fields"][data-key=\'["reference"]\']',false);await mc('close');assert.ok(await js(`document.querySelector('.merge-dialog').textContent.includes('Save your selections first')`));await mc('resume');await set('.merge-dialog [data-choice="fields"][data-key=\'["reference"]\']',true);
  await mc('confirm');assert.equal(repo.read().mergeMappings.length,0);assert.ok(await js(`document.querySelector('.merge-dialog h2').textContent.includes('Approve this merge?')`));await mc('approve');
  const merged=repo.read();assert.equal(merged.mergeMappings.length,1);assert.equal(merged.cars[1].reference,'NSR-TEST');assert.equal(merged.parts[0].quantity,1);assert.equal(merged.cars[0].archived,true);assert.equal(await js('!!globalThis.mergeInjected'),false);
  assert.equal(merged.mergeCompanions.find((r: {sourceId: string; carId: string})=>r.sourceId==='timing-ui'&&r.carId==='car-b')!/* kept by the merge */.fields.damageFactor,0);
  assert.equal(evidence.decode(merged.libraryExtras!.find((r: {originalId: string})=>r.originalId==='car-b')!).damageFactor,2); // !: the extras were added above
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await new Promise(r=>setTimeout(r,150));
  fs.writeFileSync(path.join(qa,'merge-archive.png'),(await win.webContents.capturePage()).toPNG());
  assert.equal(await js(`document.querySelectorAll('.merge-dialog [data-choice]').length`),0);
  await mc('node','0');await mc('archive-asset',String(Object.keys(((require('../src/car-merge-archive.cjs') as import('../src/car-merge-archive.cjs').CarMergeArchiveApi).thaw(merged.mergeArchives.find((a: {side: string})=>a.side==='retired')!/* the merge archived the retired car */,merged.mergeChunks) as {car: object}).car).indexOf('picture')));await wait(`document.querySelector('.merge-media img')?.complete`);await click('.merge-media button');
  await mc('hub','archives');assert.equal(await js(`document.querySelectorAll('.merge-dialog [data-merge="archive"]').length`),2);
  // A late arrival remains separate until the reviewer explicitly includes it.
  const T: import('../src/timing-integration.cjs').TimingIntegrationApi=require('../src/timing-integration.cjs');repo.change((d)=>{const s=new ((require('../src/store.cjs') as import('../src/store.cjs').StoreApi).Store)();s.data={...d,schema:11} as unknown as import('../types/domain.js').Collection /* src MergeDb's club type does not fit Collection (cross-session) */;T.receive(s,f.normal as import('../types/any-src-services.js').TimingPayload);d.timing=s.data.timing;});
  await service.request({command:{databaseId:merged.id,recoveryId:repo.state().recoveryId,sourceId:'late-test',operationId:'arrival',action:'reconcileHistory',payload:{}}});
  await mc('hub','late');const late=repo.read().mergeInclusions.find((i: {late?: boolean})=>i.late)!/* the late session */;await mc('late',late.id);await mc('late-evidence');assert.ok(await js(`document.querySelector('.merge-dialog').textContent.includes('Read-only source record')`));await mc('evidence-back');await mc('exclude');assert.equal(repo.read().mergeInclusions.find((i: {id: string})=>i.id===late.id)!/* just excluded */.status,'excluded');
  await mc('close');assert.equal(S.enabled(),initialActivation);
  return ['production gate and navigation match activation','bulk selections span pages and can be cleared by section','real pending SQLite review through worker','escaped names','field/photo choices and on-demand image/PDF','same physical stock decision','lost acknowledgement replay','resume saved choices','dirty close protection','separate explicit approval','immutable archive and preserved excluded photo','late history rejection','dark/light screenshots'];
 }finally{await service.close();ipcMain.removeHandler('sf:car-merge');if(oldContext===undefined)delete process.env.NODE_TEST_CONTEXT;else process.env.NODE_TEST_CONTEXT=oldContext;fs.rmSync(dir,{recursive:true,force:true});}
};

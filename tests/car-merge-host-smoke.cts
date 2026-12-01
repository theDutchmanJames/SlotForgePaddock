'use strict';
// Actual renderer -> existing IPC -> normal domain worker, disposable smoke profile.
const assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
type Proposal=import('../types/any-src-services.js').MergeProposal;type Inclusion=import('../types/any-src-services.js').MergeInclusion;
module.exports=async({win,store,js,wait,click,qa}: import('../types/any-tests-a.js').SmokeContext)=>{
 win.webContents.setBackgroundThrottling(false);
 const gate: typeof import('../src/car-merge-activation.json')=require('../src/car-merge-activation.json'),initialActivation=gate.enabled;assert.equal(await js('mergeReviewAvailable'),initialActivation);
 const f=(require('./support/timing-fixtures.cjs') as typeof import('./support/timing-fixtures.cjs')).fixtures();store.data=f.store.data;store.persist(store.data);
 await store.whenIdle();
 const threads: typeof import('node:worker_threads')=require('node:worker_threads'),Worker=threads.Worker;
 threads.Worker=class extends Worker{constructor(file: string | URL,options?: import('node:worker_threads').WorkerOptions){super(/^domain-worker\.c[jt]s$/.test(path.basename(String(file)))?path.join(__dirname,'support/merge-host-worker.cts'):file,options);}};
 delete require.cache[require.resolve('../src/domain-tasks.cjs')];const tasks: import('../src/domain-tasks.cjs').DomainTasksApi=require('../src/domain-tasks.cjs');threads.Worker=Worker;gate.enabled=true;
 const ready=()=>wait(`!!document.querySelector('.merge-dialog')&&document.querySelector('.merge-dialog').getAttribute('aria-busy')!=='true'`);
 const mc=async(a: string,key?: string)=>{await click(`.merge-dialog [data-merge="${a}"]${key!==undefined?'[data-key='+JSON.stringify(key)+']':''}`);await ready();};
 try{
  await js("loadView().then(()=>initMergeReview()).then(()=>openReview('Car merges'))");await wait(`!!document.querySelector('[data-action="merge-hub"]')`);
  await click('[data-action="merge-hub"]');await ready();await mc('new');await mc('main','car-b');await mc('create','car-a');
  assert.equal((store.data.mergeProposals as Proposal[])[0].status,'pending');assert.equal(!!store.data.cars.find((c: import('../types/domain.js').Car)=>c.id==='car-a')!/* fixture has it */.archived,false);
  await mc('close');await js('loadView()');assert.ok(await js("document.querySelector('#review-button').getAttribute('aria-label').includes('1 merge or late-history reviews')"));
  await click('[data-action="merge-hub"]');await ready();await mc('inspect',(store.data.mergeProposals as Proposal[])[0].id);await mc('confirm');await mc('approve');
  assert.equal(store.data.mergeMappings!.length,1);assert.equal(store.data.cars.find((c: import('../types/domain.js').Car)=>c.id==='car-a')!.archived,true);assert.equal(store.data.mergeArchives!.length,2); // !: merge init() adds the lists; the fixture has car-a
  await mc('close');
  await tasks.run(store,{kind:'timing',bytes:Buffer.from(JSON.stringify(f.normal))});assert.equal(store.data.mergeInclusions!/* merge init() adds it */.length,1);assert.equal((store.data.mergeInclusions as Inclusion[])[0].status,'pending');
  await js('loadView()');assert.ok(await js("document.querySelector('#review-button').getAttribute('aria-label').includes('1 merge or late-history reviews')"));
  await click('[data-action="merge-hub"]');await ready();await mc('hub','late');await mc('late',(store.data.mergeInclusions as Inclusion[])[0].id);
  assert.ok(await js("document.querySelector('.merge-dialog h2').textContent.includes('Review late old-car history')"));
  await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await new Promise(r=>setTimeout(r,500));fs.writeFileSync(path.join(qa,'merge-host-late-review.png'),(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG());
  await mc('include');assert.equal((store.data.mergeInclusions as Inclusion[])[0].status,'included');
  await mc('close');await js('loadView()');assert.ok(await js("document.querySelector('#review-button').getAttribute('aria-label').includes('0 merge or late-history reviews')"));
  assert.equal((require('../src/sqlite-storage.cjs') as import('../src/sqlite-storage.cjs').SqliteStorageApi).read(store.file!/* smoke store has a file */).schema,11);
  return 'Host merge UI: closed gate, real IPC/background approval, archive, durable pending review, automatic intake, Review badge and late inclusion passed.';
 }finally{gate.enabled=initialActivation;}
};

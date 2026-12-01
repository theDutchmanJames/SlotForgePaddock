type Car=import('../types/domain.js').Car;
const assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
const {Store}: import('../src/store.cjs').StoreApi=require('../src/store.cjs'),{Network}: import('../src/network.cjs').NetworkApi=require('../src/network.cjs'),{Club}: import('../src/club.cjs').ClubApi=require('../src/club.cjs');
module.exports=async({win,store,network,js,wait,click,fill,submit,qa}: import('../types/any-tests-a.js').SmokeContext)=>{
 const checks=[],club=network.club!/* the main process attaches the club */;
 await click('[data-action="nav"][data-id="Connections"]');
 await click('[data-action="club-enable"]');await fill({name:'Main club computer',password:'race',confirm:'race'});
 await js(`document.querySelector('[name="confirmed"]').checked=true`);
 const start=network.start.bind(network);network.start=async()=>{throw Error('Test listener unavailable');};
 try{await submit();}finally{network.start=start;}
 assert.equal(club.coordinator,true);assert.equal(club.device.hostPassword,'race');
 assert.match(await js(`document.querySelector('#toast').innerText`),/settings saved.*could not start/i);
 await click('[data-action="club-start"]');
 checks.push('failed first hosting start retains the saved setup and offers a working retry');
 assert.equal(club.coordinator,true);await wait(`document.body.textContent.includes('Dealership Mode')`);assert.equal(network.clubCode,'race');assert.equal(network.hostingMode,'dealership');assert.equal(await js("!!document.querySelector('[data-action=\"set-host-password\"]')"),false);await click('[data-action="club-stop"]');await click('[data-action="club-start"]');assert.equal(network.clubCode,'race');await wait(`!!document.querySelector('[data-action="club-stop"]')`);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');fs.writeFileSync(path.join(qa,'dealership-password-host.png'),(await win.webContents.capturePage()).toPNG());await js(`document.querySelector('.club-connections [data-action="club-stop"]').scrollIntoView({block:'center'})`);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');fs.writeFileSync(path.join(qa,'dealership-host-actions.png'),(await win.webContents.capturePage()).toPNG());await js('scrollTo(0,0)');checks.push('Dealership Mode starts with one remembered password and separate hosting controls');
 await click('[data-action="nav"][data-id="Cars"]');await click('[data-action="add-car"]');
 await fill({name:'Club review UI car',maker:'NSR','technical.motor':'21.5k RPM'});await submit();
 assert.ok(!store.data.cars.some((c: Car)=>c.name==='Club review UI car'));
 await wait(`page==='Review'&&reviewTab==='Club changes'&&!!document.querySelector('[data-action="club-compare"]')`);
 await click('[data-action="club-compare"]');await wait(`document.querySelector('#modal-form').textContent.includes('Club review UI car')`);
 fs.writeFileSync(path.join(qa,'club-review-dark.png'),(await win.webContents.capturePage()).toPNG());
 await js(`db.settings.theme='light';applyTheme()`);win.setSize(960,760);
 fs.writeFileSync(path.join(qa,'club-review-light-small.png'),(await win.webContents.capturePage()).toPNG());
 assert.equal(await js(`document.documentElement.scrollWidth>innerWidth+1`),false);
 win.setSize(1440,980);await js(`db.settings.theme='dark';applyTheme()`);
 await submit();assert.ok(store.data.cars.some((c: Car)=>c.name==='Club review UI car'));
 checks.push('car creation queues and approval commits from Review UI');
 const car=store.data.cars.find((c: Car)=>c.name==='Club review UI car')!/* approved above */;
 // Existing queued proposals from older clients still support selective review.
 await club.propose('car.save',{id:car.id,revision:car.revision,data:{name:'Rejected name'}});
 await click('[data-action="club-review"]');await click('[data-action="club-compare"]');await click('[data-action="club-reject"]');await wait(`!document.querySelector('#dialog').open`);
 assert.equal(store.data.cars.find((c: Car)=>c.id===car.id)!.name,'Club review UI car');checks.push('dealership computer rejects a proposed edit without changing the car'); // !: the car exists
 await club.propose('car.save',{id:car.id,revision:store.data.cars.find((c: Car)=>c.id===car.id)!/* the car exists */.revision,data:{name:'Selective UI name',livery:'Do not apply'}});
 await click('[data-action="club-review"]');await click('[data-action="club-compare"]');await wait(`!!document.querySelector('[data-club-accept-field="livery"]')`);await click('[data-review-bulk="none"]');assert.equal(await js("document.querySelectorAll('[data-club-accept-field]:checked').length"),0);await click('[data-review-bulk="all"]');assert.equal(await js("document.querySelectorAll('[data-club-accept-field]:checked').length"),2);await js(`document.querySelector('[data-club-accept-field="livery"]').checked=false`);await submit();assert.equal(store.data.cars.find((c: Car)=>c.id===car.id)!.name,'Selective UI name');assert.notEqual(store.data.cars.find((c: Car)=>c.id===car.id)!.livery,'Do not apply');checks.push('Dealership review applies only selected independent text fields'); // !: the car exists
 const folder=fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(),'paddock-club-ui-'));
 const remoteStore=new Store(path.join(folder,'database.json'));remoteStore.mutate('car.save',{data:{name:'Remote club Lexus'}});
 const remoteNet=new Network(remoteStore),remoteClub=new Club(remoteStore,remoteNet,folder);
 try{
  remoteClub.enable('Other club dealership computer','Club test password');await remoteNet.start();
  await click('[data-action="nav"][data-id="Connections"]');
  // The local dealership computer can keep its collection and open another club copy.
  await js(`clubJoin()`);await fill({address:'127.0.0.1:'+remoteNet.port,name:'Club laptop',code:remoteNet.clubCode!/* the remote club is enabled */});await submit();
  await wait(`clubState.active&&clubState.state==='connected'`);assert.equal(club.cache.data.cars[0].name,'Remote club Lexus');
  assert.ok(store.data.cars.some((c: Car)=>c.id===car.id));checks.push('joining preserves the separate local collection');
  fs.writeFileSync(path.join(qa,'club-connections.png'),(await win.webContents.capturePage()).toPNG());
  club.disconnect();remoteStore.mutate('car.save',{id:remoteStore.data.cars[0].id,revision:1,data:{name:'New official Lexus'}});remoteStore.replace(remoteStore.snapshot());
  await click('[data-action="club-join"]');await fill({address:'127.0.0.1:'+remoteNet.port,name:'Club laptop',code:remoteNet.clubCode!/* the remote club is enabled */});await submit();
  await wait(`document.querySelector('.club-outdated')&&!!document.querySelector('[data-action="club-update"]')`);
  assert.equal(club.cache.data.cars[0].name,'Remote club Lexus');
  fs.writeFileSync(path.join(qa,'club-outdated.png'),(await win.webContents.capturePage()).toPNG());
  await click('[data-action="club-update"]');await submit();assert.equal(club.cache.data.cars[0].name,'New official Lexus');
  assert.ok(fs.existsSync(club.backupPath!/* set by the update */));checks.push('outdated copy requires explicit update and writes recovery backup');
  await click('[data-action="nav"][data-id="Cars"]');await click('[data-action="add-car"]');await fill({name:'Proposed by laptop'});await submit();
  assert.ok(remoteStore.data.club!.proposals.some((p)=>(p.payload!.data as {name?: string}).name==='Proposed by laptop')); // !: the remote club holds car.save proposals
  await wait(`page==='Review'&&!document.querySelector('[data-action="club-compare"]')`);checks.push('connected member proposes changes without gaining review authority');
  await click('[data-action="club-connections"]');await click('[data-action="club-personal"]');await wait(`!clubState.active`);
  assert.ok(store.data.cars.some((c: Car)=>c.id===car.id));checks.push('switching back restores the local collection view');
 }finally{club.disconnect();if(club.device.pair&&!club.device.outbox.length)club.leave();remoteClub.close();await remoteNet.stop();remoteNet.close();fs.rmSync(folder,{recursive:true,force:true});}
 return checks;
};

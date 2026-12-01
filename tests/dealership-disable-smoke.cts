'use strict';
const assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
module.exports=async(win: import('electron').BrowserWindow,store: import('../types/any-tests-a.js').Store,root: string)=>{
 win.webContents.setBackgroundThrottling(false);const errors: string[]=[];
 win.webContents.on('console-message',(_e,...args)=>{for(const a of args)if(typeof a==='string'&&/Uncaught|ReferenceError|TypeError/.test(a))errors.push(a);});
 const js=(code: string)=>win.webContents.executeJavaScript(code,true),wait=async (expression: string)=>{for(let i=0;i<200;i++){if(await js(expression))return;await new Promise(r=>setTimeout(r,50));}throw Error('Dealership UI wait failed: '+expression+'\n'+await js('document.body.innerText'));};
 const click=async (selector: string)=>{await wait(`!!document.querySelector(${JSON.stringify(selector)})`);await js(`document.querySelector(${JSON.stringify(selector)}).click()`);await wait('!actionBusy&&!viewPendingKey');};
 await wait("document.body.textContent.includes('On the workbench')");
 await click('[data-action="nav"][data-id="Connections"]');
 await wait("document.body.textContent.includes('Dealership offline')");
 const timing=await (require('../packages/shared-library/index.cjs') as import('../packages/shared-library/index.cjs').SharedLibraryApi).open({application:'SlotForge Timing',installationId:'disable-test',sharedRoot:path.join(root,'shared')});
 try{
  const before=await timing.status();await click('[data-action="club-disable"]');
  await wait("document.querySelector('#dialog').open");await js("document.querySelector('#modal-form').requestSubmit()");
  await wait("!document.querySelector('#dialog').open&&!db.club");
  assert.equal(store.data.club,null);assert.equal(await js("!!document.querySelector('[data-action=\"club-disable\"]')"),false);
  assert.equal(await js("!!document.querySelector('.club-banner')"),false);
  const after=await timing.status();assert.equal(after.databaseId,before.databaseId);assert.equal(after.recoveryId,before.recoveryId);assert.equal((await timing.catalogue()).total,1);
  assert(fs.readdirSync(path.join(root,'paddock-profile','club-backups')).some((v)=>v.startsWith('before-disabling-dealership-')));
  assert.deepEqual(errors,[]);await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');const image=await win.webContents.capturePage();fs.writeFileSync(path.join(root,'native-paddock.png'),image.toPNG());
  fs.writeFileSync(path.join(root,'native-result.json'),JSON.stringify({passed:true,checks:['Offline host without password exposes exit','Confirmation saves and closes','Dealership banner removed','Cars preserved','Shared library identity and recovery unchanged','Recovery backup saved'],rendererErrors:errors},null,2));
 }finally{await timing.close();}
};

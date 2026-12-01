'use strict';
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path');
const {open}: import('../packages/shared-library/index.cjs').SharedLibraryApi=require('../packages/shared-library/index.cjs');
import type { Loose, TempDir } from '../types/any-tests-b.js';
test('original source identity stays authoritative if Timing initializes a new private identity later',async (t)=>{
 const root=(require('./support/temp-dir.cjs') as TempDir)('library-identity-'),appData=path.join(root,'profiles'),profile=path.join(appData,'slotforge-timing'),sharedRoot=path.join(root,'shared');fs.mkdirSync(profile,{recursive:true});const file=path.join(profile,'slotforge-timing.json'),raw={version:1,slotcars:[{id:'old',model:'Old car'}],sessions:[],laps:[]};fs.writeFileSync(file,JSON.stringify(raw));const handles: Awaited<ReturnType<typeof open>>[]=[];t.after(async()=>{await Promise.all(handles.map(h=>h.close()));fs.rmSync(root,{recursive:true,force:true});});
 const p=await open({application:'SlotForge Paddock',installationId:'Paddock',sharedRoot,appData});handles.push(p);const info=await p.bootstrapInfo(),receipt=info.adoption[0];assert.ok(receipt.sourceId.startsWith('legacy-'));assert.equal(receipt.originKey.length,64);await p.close();
 (raw as typeof raw & Loose).paddock={sourceId:'newly-initialized-private-id'};fs.writeFileSync(file,JSON.stringify(raw));
 const timing=await open({application:'SlotForge Timing',installationId:'Timing',sharedRoot,appData});handles.push(timing);assert.equal((await timing.bootstrapInfo()).adoption[0].sourceId,receipt.sourceId);assert.ok((await timing.origin({sourceId:receipt.sourceId,originalId:'old'})).carId);assert.equal((await timing.catalogue()).total,1);
});

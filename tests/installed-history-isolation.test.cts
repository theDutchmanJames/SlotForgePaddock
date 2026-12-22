'use strict';
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path'),vm: typeof import('node:vm')=require('node:vm');
/** An event handler the bootstrap registers on the stand-in app or window. */
type Listener=(...args: unknown[])=>void;
/** The parts of Electron's app the installed bootstrap uses. */
interface FakeApp{isPackaged: boolean; on(name: string,fn: Listener): void; setPath(name: string,value: string): void; getPath(name: string): string; getAppPath(): string; disableHardwareAcceleration(): void; setAsDefaultProtocolClient(protocol: string): boolean|void; removeAsDefaultProtocolClient(protocol: string): boolean|void}
/** The parts of a BrowserWindow the bootstrap uses. */
interface FakeWindow{webContents: {setBackgroundThrottling(): void; on(name: string,fn: Listener): void; getURL(): string}; setSize(): void; setOpacity(v: number): void; opacity?: number; painted?: boolean}
const source=fs.readFileSync(path.join(__dirname,'support/installed-history-bootstrap.cjs'),'utf8');
function bootstrap(role: string,{outside=false,timingMain='main/main.js'}={}){
 const root=path.resolve('.qa/installed-history-isolation'),config={appData:path.join(root,'roaming'),localAppData:outside?path.resolve('outside-qa'):path.join(root,'local')};
 const calls={registry:0,main:0,mkdir:0},events: Record<string, Listener>={},paths: Record<string, string>={};
 const app: FakeApp={isPackaged:true,on:(name,fn)=>{events[name]=fn;},setPath:(name,value)=>{paths[name]=value;},getPath:(name)=>paths[name],getAppPath:()=>path.join(root,role,'app.asar'),disableHardwareAcceleration(){},setAsDefaultProtocolClient(){calls.registry++;},removeAsDefaultProtocolClient(){calls.registry++;}};
 const fileSystem={readFileSync:()=>JSON.stringify(config),mkdirSync:()=>{calls.mkdir++;},existsSync:(file: string)=>file!==path.join(root,'timing','app.asar','main','main.js')||timingMain==='main/main.js',writeFileSync(){},appendFileSync(){}};
 const BrowserWindow=function(){};BrowserWindow.prototype.showInactive=function(){this.painted=true;};
 const context={require(name: string){if(name==='node:fs')return fileSystem;if(name==='node:path')return path;if(name==='electron')return {app,BrowserWindow,dialog:{}};if(name==='./package.json')return {installedQaRole:role};if(name===(role==='paddock'?'./src/main.cjs':'./'+timingMain)){calls.main++;assert.equal(app.setAsDefaultProtocolClient('slotforge-paddock'),false);assert.equal(app.removeAsDefaultProtocolClient('slotforge-paddock'),false);return {};}throw Error('Unexpected dependency '+name);},process:{env:{SLOTFORGE_INSTALLED_QA:root},execPath:path.join(root,role,'app.exe'),on(){},pid:1},setInterval:()=>({unref(){}})};
 return {run:()=>vm.runInNewContext(source,context),calls,events};
}
for(const [role,timingMain] of [['paddock'],['timing','main/main.js'],['timing','main.js']])test(role+(timingMain?' ('+timingMain+')':'')+' packaged QA suppresses OS protocol changes before normal startup and paints without focus',()=>{
 const f=bootstrap(role!,{timingMain});f.run();assert.equal(f.calls.main,1);assert.equal(f.calls.registry,0);
 const events: Record<string, Listener>={},win: FakeWindow={webContents:{setBackgroundThrottling(){},on:(name,fn)=>{events[name]=fn;},getURL:()=>'/renderer/index.html'},setSize(){},setOpacity(v){this.opacity=v;}};
 f.events['browser-window-created'](null,win);events['did-finish-load']();assert.equal(win.opacity,0);assert.equal(win.painted,true);assert.equal(f.calls.registry,0);
});
test('packaged QA rejects profile paths outside its isolated root before file or app startup',()=>{
 const f=bootstrap('paddock',{outside:true});assert.throws(f.run,/QA profile must stay inside/);assert.equal(f.calls.mkdir,0);assert.equal(f.calls.main,0);assert.equal(f.calls.registry,0);
});

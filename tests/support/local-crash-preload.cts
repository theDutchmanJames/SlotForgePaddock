'use strict';
// Test-only fault injection, inherited by the host's database worker. Never
// loaded by production entry points. Arm only a freshly created temp profile.
const fs: typeof import('node:fs')=require('node:fs'),path: typeof import('node:path')=require('node:path'),{isMainThread}: typeof import('node:worker_threads')=require('node:worker_threads');
const root=process.env.SF_TEST_CRASH_ROOT;
if(!isMainThread&&root&&path.basename(root).startsWith('sf-local-qualify-')){
 const {DatabaseSync}: typeof import('node:sqlite')=require('node:sqlite'),exec=DatabaseSync.prototype.exec;
 DatabaseSync.prototype.exec=function(this: import('node:sqlite').DatabaseSync,sql: string){
  const arm=path.join(root,'crash-arm.json'),marker=path.join(root,'crash-reached.json');let mode: string|undefined;
  if(/^COMMIT;?$/i.test(sql.trim())&&fs.existsSync(arm)){
   const file=this.prepare('PRAGMA database_list').all().find(r=>r.name==='main')?.file as string|undefined;
   const setup: {mode: string; staging?: boolean}=JSON.parse(fs.readFileSync(arm)),target=path.join(root,'database.sqlite'+(setup.staging?'.history-staging.sqlite':''));
   if(file&&path.resolve(file)===target&&(this.prepare('SELECT total_changes() n').get() as {n: number}).n>0){mode=setup.mode;fs.unlinkSync(arm);}
  }
  const park=()=>{fs.writeFileSync(marker,JSON.stringify({mode}));Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);};
  if(mode==='before-commit')park();const result=exec.call(this,sql);if(mode==='after-commit')park();return result;
 };
}

'use strict';
type Store = InstanceType<import('../../src/store.cjs').StoreApi['Store']>;
type LocalLibrary = InstanceType<import('../../src/local-library.cjs').LocalLibraryApi['LocalLibrary']>;
// One control message from the parent (local-recovery-qualification.cjs).
interface Control { id?: number; op: string; p?: Record<string, unknown>; commandId?: string }
// What a failed control throws: an Error, sometimes with an API or storage code.
type Failure = Error & { apiCode?: string; code?: string };
const path: typeof import('node:path')=require('node:path'),{Store,initial}: import('../../src/store.cjs').StoreApi=require('../../src/store.cjs'),{LocalLibrary}: import('../../src/local-library.cjs').LocalLibraryApi=require('../../src/local-library.cjs');
const root=process.argv[2];if(!root||!path.basename(root).startsWith('sf-local-qualify-'))throw Error('Disposable qualification profile required.');
// store and service are set before the first control message is accepted; restoreCopy by 'backup'
// before the parent sends 'restore'.
let store!: Store,service!: LocalLibrary,restoreCopy!: ReturnType<Store['snapshot']>,release: ((value?: unknown)=>void)|null|undefined,closing=false;
// Started with fork(), so process.send exists.
const send=(value: unknown)=>{if(process.connected)process.send!(value);};
(async()=>{
 store=await Store.open(path.join(root,'database.sqlite'));service=new LocalLibrary({store,profile:root,folder:path.join(root,'discovery')});await service.start();if(service.error)throw Error(service.error);send({ready:true,file:service.file});
 process.on('message',async message=>{const {id,op,p={}}=message as Control;try{let value: unknown;
  if(op==='history-review')value=await (require('../../src/domain-tasks.cjs') as import('../../src/domain-tasks.cjs').DomainTasksApi).run(store,{kind:'history-import',action:'review',input:p});
  else if(op==='review')value=await store.mutateAsync('submission.review',p,{snapshot:false,commandId:(message as Control).commandId});
  else if(op==='save')value=await store.mutateAsync('car.save',p,{snapshot:false});
  else if(op==='hold'){if(release)throw Error('Already held');store.pendingWrite=new Promise(r=>{release=r;});value=true;}
  else if(op==='release'){const r=release;release=null;store.pendingWrite=null;r?.();value=true;}
  else if(op==='pending')value=store.domainPending||0;
  else if(op==='backup'){restoreCopy=store.snapshot();value={databaseId:store.data.id};}
  else if(op==='restore'){await store.restoreAsync(restoreCopy,store.data.revision);value={databaseId:store.data.id};}
  else if(op==='reset'){await store.restoreAsync(initial(),store.data.revision);value={databaseId:store.data.id};}
  else if(op==='disable'){await service.setEnabled(false);value=true;}
  else if(op==='enable'){await service.setEnabled(true);value={file:service.file};}
  else if(op==='close'){closing=true;service.quiesce();await service.idle();await store.whenIdle();service.close();send({id,value:true});process.disconnect();return;}
  else throw Error('Unknown qualification control.');send({id,value});
 }catch(e){send({id,error:(e as Failure).message,code:(e as Failure).apiCode||(e as Failure).code});}});
 process.on('disconnect',()=>{if(!closing)process.exit(1);});
})().catch(e=>{send({error:e.message});process.exitCode=1;process.disconnect();});

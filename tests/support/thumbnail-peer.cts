'use strict';
// A disposable process running the real public engine, with a controllable encoder.
const fs: typeof import('node:fs')=require('node:fs'),fixture=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
let handle: any,hold=false,serial=0;const encodings=new Map();
process.on('message',async message=>{try{
 if((message as any).method==='open'){
  hold=!!(message as any).input.hold;handle=await require(process.argv[2]).open({application:(message as any).input.application,installationId:(message as any).input.application,sharedRoot:fixture.root,legacyProfiles:[],...((message as any).input.encoder===false?{}:{thumbnailEncoder:async (source: any)=>{const id=++serial;process.send!({event:'encoding',id,source});if(hold)await new Promise(resolve=>encodings.set(id,resolve));const found=fixture.photos.find((p: any)=>p.original===source);if(!found)throw Error('Unexpected original');return found.preview;}})});process.send!({id:(message as any).id,value:await handle.status()});
 }else if((message as any).method==='release'){hold=false;for(const resolve of encodings.values())resolve();encodings.clear();process.send!({id:(message as any).id,value:true});}
 else if((message as any).method==='close'){await handle.close();process.send!({id:(message as any).id,value:true},()=>process.disconnect());}
 else process.send!({id:(message as any).id,value:await handle[(message as any).method](...((message as any).method==='car'?[(message as any).input.id,(message as any).input.options]:[(message as any).input]))});
 }catch(error){process.send!({id:(message as any).id,error:{message:(error as any).message,code:(error as any).code}});}});

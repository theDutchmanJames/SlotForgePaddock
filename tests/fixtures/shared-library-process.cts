'use strict';
const {open}: import('../../packages/shared-library/index.cjs').SharedLibraryApi=require('../../packages/shared-library/index.cjs');
let library: any,queue=Promise.resolve();
process.on('message',message=>{queue=queue.then(async()=>{try{
 let value;if((message as any).method==='open'){library=await open((message as any).input);value={pid:process.pid,...await library.status()};}
 else if((message as any).method==='close'){await library.close();process.send!({id:(message as any).id,value:true},()=>process.disconnect());return;}
 else if((message as any).method==='car')value=await library.car((message as any).input);
 else value=await library[(message as any).method]((message as any).input);
 process.send!({id:(message as any).id,value});
}catch(e){process.send!({id:(message as any).id,error:{code:(e as any).code,message:(e as any).message}});}});});

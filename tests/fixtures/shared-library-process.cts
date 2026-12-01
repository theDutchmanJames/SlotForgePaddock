'use strict';
const {open}: import('../../packages/shared-library/index.cjs').SharedLibraryApi=require('../../packages/shared-library/index.cjs');
/** A request from the test process (shared-library-concurrency.test.cts): a Handle method name and its argument. */
type Message={id: number; method: string; input: unknown};
let library: import('../../packages/shared-library/declarations/index.d.cts').Handle,queue=Promise.resolve();
process.on('message',message=>{queue=queue.then(async()=>{try{
 let value;if((message as Message).method==='open'){library=await open((message as Message).input as import('../../packages/shared-library/declarations/index.d.cts').OpenOptions);value={pid:process.pid,...await library.status()};}
 else if((message as Message).method==='close'){await library.close();process.send!({id:(message as Message).id,value:true},()=>process.disconnect());return;}
 else if((message as Message).method==='car')value=await library.car((message as Message).input as string);
 else value=await (library as unknown as Record<string, (input: unknown)=>Promise<unknown>>)[(message as Message).method]((message as Message).input);
 process.send!({id:(message as Message).id,value});
}catch(e){process.send!({id:(message as Message).id,error:{code:(e as Error&{code?: string}).code,message:(e as Error).message}});}});});

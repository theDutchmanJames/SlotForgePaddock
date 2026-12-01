'use strict';
import type { CodedError } from '../types/any-tests-b.js';
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),{EventEmitter}: typeof import('node:events')=require('node:events'),{Writer}: import('../src/sqlite-writer.cjs').SqliteWriterApi=require('../src/sqlite-writer.cjs');
type WriterError=CodedError&{httpStatus?: number};
type Worker=import('node:worker_threads').Worker;
/** a stand-in for the writer's worker thread: it keeps the last job posted to it */
class Fake extends EventEmitter{declare job: {id: number};ref(){}unref(){}postMessage(job: {id: number}){this.job=job;}terminate(){return Promise.resolve();}}
test('worker queue is bounded and preserves explicit domain error codes',async()=>{
 const fake=new Fake(),writer=new Writer(()=>fake as unknown as Worker,{maxQueue:1});const first=writer.write('file',{},null);
 await assert.rejects(writer.write('file',{},null),(e: WriterError)=>e.code==='WORKER_BUSY');
 fake.emit('message',{id:fake.job.id,error:'No permission',apiCode:'TIMING_PERMISSION_REQUIRED',httpStatus:403});await assert.rejects(first,(e: WriterError)=>e.apiCode==='TIMING_PERMISSION_REQUIRED'&&e.httpStatus===403);
 const next=writer.write('file',{},null);fake.emit('message',{id:fake.job.id,value:'ok'});assert.equal(await next,'ok');
});
test('timed-out work is uncertain and recovery waits until the old worker has stopped',async()=>{
 const first=new Fake(),second=new Fake();let finish!: ()=>void,created=0;first.terminate=()=>new Promise<void>(resolve=>{finish=resolve;});
 const writer=new Writer(()=>(++created===1?first:second) as unknown as Worker,{timeoutMs:20});
 await assert.rejects(writer.write('file',{},null),(e: WriterError)=>e.code==='WRITE_UNCERTAIN');
 const recovery=writer.write('file',{},null);assert.equal(created,1);finish!();await writer.stopping;assert.equal(created,2);
 second.emit('message',{id:second.job.id,value:'recovered'});assert.equal(await recovery,'recovered');
});
test('a crashed worker rejects all waiting jobs without starting them',async()=>{
 const fake=new Fake(),writer=new Writer(()=>fake as unknown as Worker);const a=writer.write('file',{},null),b=writer.write('file',{},null);fake.emit('exit',1);
 const results=await Promise.allSettled([a,b]);assert.ok(results.every(r=>r.status==='rejected'&&r.reason.code==='WRITE_UNCERTAIN'));await writer.stopping;
});

const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),path: typeof import('node:path')=require('node:path');
const {fork}: typeof import('node:child_process')=require('node:child_process');
/** A peer's reply message (tests/support/network-peer.cjs). */
type PeerReply={id: number; value?: unknown; error?: string};
function peer(t: import('node:test').TestContext): (action: string, options?: object) => Promise<any>{const child=fork(path.join(__dirname,'support','network-peer.cts'),[],{stdio:['ignore','ignore','inherit','ipc'],windowsHide:true});let seq=0;const pending=new Map<number, {resolve: (value: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout}>(); // any: untrusted IPC payload
  child.on('message',(m: PeerReply)=>{const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error)):p.resolve(m.value);});
  child.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Test peer exited'));}pending.clear();});
  t.after(()=>{if(child.connected)child.disconnect();});
  return (action: string,options={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('Peer timeout: '+action));},15000);pending.set(id,{resolve,reject,timer});child.send({id,action,...options});});
}
test('independent processes discover, connect, refresh, submit once after a lost acknowledgement and enforce revoked access',async (t)=>{
  const host=peer(t),client=peer(t),sharing=await host('start');await host('add',{name:'Club process car'});const memberId=await client('add',{name:'Member process car'});
  const hostId=(await host('inspect')).database.id,found=await client('discover');assert.ok(found.some((h: {id: string})=>h.id===hostId));
  const read=await client('connect',{address:'127.0.0.1:'+sharing.port,code:sharing.code});assert.equal(read.data.cars[0].name,'Club process car');assert.equal(read.data.cars[0].privateNotes,undefined);
  await host('add',{name:'Added while connected'});assert.equal((await client('poll')).data.cars.length,2);
  await assert.rejects(client('submit',{carId:memberId,dropAck:true}),/retry copy/);assert.equal((await client('retry')).duplicate,true);assert.equal((await host('inspect')).database.submissions.length,1);
  await host('controls',{options:{rotate:true}});assert.equal((await client('poll')).status.remote.state,'access-required');assert.equal((await client('inspect')).database.cars.length,1);
  await host('stop');
});

const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict');
const {Network}: import('../src/network.cjs').NetworkApi=require('../src/network.cjs'),{Store}: import('../src/store.cjs').StoreApi=require('../src/store.cjs');
async function hostFor(t: import('node:test').TestContext){const host=new Network(new Store());await host.start();t.after(()=>host.stop());return {host,address:'127.0.0.1:'+host.port,client:new Network(new Store())};}
test('custom passwords replace only their access code and retain separate permissions',async (t)=>{
  const {host,address,client}=await hostFor(t),old=host.status();
  host.controls({access:'browse',password:'club visitors'});
  host.controls({access:'submit',password:'club members'});
  host.controls({access:'timing',password:'race night 2026!'});
  for(const [password,submit,timingResults]of [['club visitors',false,false],['club members',true,false],['race night 2026!',false,true]] as [string,boolean,boolean][]){
    const response=await client.request(address,password,'/v1/status');assert.deepEqual(response.permissions,{browse:true,submit,timingResults});
  }
  assert.equal((await client.request(address,'race night 2026!','/v1/status')).permissions.timingResults,true);
  await client.connect(address,'club visitors');assert.equal(client.remote!.permissions!.submit,false); // !: connect() just set remote and its permissions
  for(const key of [old.code,old.browseCode,old.timingCode,'Club visitors'])await assert.rejects(client.request(address,key,'/v1/status'),(e: {httpStatus?: number})=>e.httpStatus===401);
  assert.equal(JSON.stringify(host.store.snapshot()).includes('club visitors'),false);
  assert.equal(JSON.stringify(client.status()).includes('club visitors'),false);
  host.controls({allowSubmissions:false});assert.equal(host.access('club members')!/* a set password */.submit,false);
});
test('password validation is atomic and prevents permission collisions',async (t)=>{
  const {host}=await hostFor(t);host.controls({access:'browse',password:'Visitors 2026'});const before=host.status();
  for(const change of [{access:'submit',password:'Visitors 2026'},{access:'bogus',password:'Valid pass'},{access:'__proto__',password:'Valid pass'},{access:'browse',password:'short'},{access:'browse',password:' leading spaces'},{access:'browse',password:'trailing spaces '},{access:'browse',password:'newline\npassword'},{access:'browse',password:'é'.repeat(10)},{access:'browse',password:'a'.repeat(129)},{access:'browse',password:null},{access:'browse',password:'Valid pass',rotate:true},{access:'browse',password:'Valid pass',allowSubmissions:'yes'}]){
    assert.throws(()=>host.controls({allowSubmissions:false,...change}));assert.deepEqual(host.status(),before);
  }
  host.controls({access:'browse',password:'a'.repeat(128)});assert.ok(host.access('a'.repeat(128)));
});
test('revocation and restarting sharing reset custom passwords',async (t)=>{
  const {host}=await hostFor(t);host.controls({access:'submit',password:'Club password'});host.controls({rotate:true});assert.equal(host.access('Club password'),null);
  host.controls({access:'submit',password:'Club password'});await host.stop();assert.equal(host.status().code,'');await host.start();assert.equal(host.access('Club password'),null);assert.match(host.code,/^[a-f0-9]{24}$/);
});
test('repeated failed authentication is limited per peer and expires',async (t)=>{
  const {host,address,client}=await hostFor(t);host.controls({access:'browse',password:'Club password'});
  for(let i=0;i<10;i++)await assert.rejects(client.request(address,'wrong','/v1/status'),(e: {httpStatus?: number})=>e.httpStatus===401);
  await assert.rejects(client.request(address,'Club password','/v1/status'),(e: {httpStatus?: number})=>e.httpStatus===429);
  for(const entry of host.authAttempts.values())entry.until=Date.now()-1;
  await client.connect(address,'Club password');assert.equal(host.authAttempts.size,0);
  await assert.rejects(client.request(address,'wrong','/v1/status'));host.controls({access:'browse',password:'Updated password'});assert.equal(host.authAttempts.size,0);
});

test('browse access cannot reset failed guesses for higher-permission passwords',async (t)=>{
  const {host,address,client}=await hostFor(t);host.controls({access:'browse',password:'Known browse password'});host.controls({access:'timing',password:'Private timing password'});
  for(let i=0;i<10;i++){
    await client.request(address,'Known browse password','/v1/status');
    await assert.rejects(client.request(address,'Wrong timing guess','/v1/status'),(e: {httpStatus?: number})=>e.httpStatus===401);
  }
  await assert.rejects(client.request(address,'Wrong timing guess','/v1/status'),(e: {httpStatus?: number})=>e.httpStatus===429);
});

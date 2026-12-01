const {Store}: import('../../src/store.cjs').StoreApi=require('../../src/store.cjs');
const {Network}: import('../../src/network.cjs').NetworkApi=require('../../src/network.cjs');
type Command={id: number; action: string; name?: string; address?: string; code?: string; dropAck?: boolean; carId?: string; options?: Record<string, unknown>};
const store=new Store(),network=new Network(store);let dropAck=false;
const request=network.request.bind(network);network.request=async(...args: Parameters<typeof request>)=>{const result=await request(...args);if(dropAck&&args[2]==='/v1/submissions'){dropAck=false;throw Error('Simulated lost acknowledgement');}return result;};
process.on('message',async message=>{try{let value;
  switch((message as Command).action){
    case 'start':value=await network.start();break;
    case 'discover':value=await network.discover();break;
    case 'add':value=store.mutate('car.save',{data:{name:(message as Command).name,privateNotes:'Private test data'}}).result;break;
    case 'connect':value=await network.connect((message as Command).address!,(message as Command).code!);break; // !: the connect command always sends both
    case 'poll':network.nextPoll=0;await network.poll();value={status:network.status(),data:network.cached};break;
    case 'submit':dropAck=!!(message as Command).dropAck;value=await network.submit([(message as Command).carId]);break;
    case 'retry':value=await network.retrySubmission();break;
    case 'controls':value=network.controls((message as Command).options);break;
    case 'inspect':value={database:store.snapshot(),status:network.status()};break;
    case 'stop':await network.stop();network.disconnect();value=true;break;
    default:throw Error('Unknown test operation');
  }process.send!({id:(message as Command).id,value});
}catch(e){process.send!({id:(message as Command).id,error:(e as Error).message});}});
process.on('disconnect',()=>{network.close();process.exit(0);});

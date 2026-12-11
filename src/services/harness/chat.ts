import type { MessageStreamEvent } from '../api/types.js'
import { getAbortReason, throwIfAborted } from '../../utils/abort.js'
export type HarnessChatRoute = {profileId:string; baseUrl:string; mode:string; model:string; prompt:string}
type Snapshot={id:string;state:'running'|'done'|'error'|'cancelled';text:string;error:string}
type NativeChat={
  startChat(options:HarnessChatRoute & {requestId:string}):Promise<Snapshot>
  pollChat(options:{requestId:string}):Promise<Snapshot>
  cancelChat(options:{requestId:string}):Promise<void>
}
function nativeChat():NativeChat|undefined {
  return (window as Window & {Capacitor?:{Plugins?:{ChatDemoHarness?:NativeChat}}}).Capacitor?.Plugins?.ChatDemoHarness
}
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
export async function* streamHarnessChat(route:HarnessChatRoute,signal:AbortSignal):AsyncGenerator<MessageStreamEvent>{
  const native=nativeChat()
  if(!native?.startChat||!native.pollChat||!native.cancelChat)throw Error('HARNESS_BRIDGE_UNAVAILABLE')
  const requestId=crypto.randomUUID()
  const cancel=()=>{void native.cancelChat({requestId}).catch(()=>{})}
  let complete=false
  let received=''
  const deadline=Date.now()+200000
  signal.addEventListener('abort',cancel,{once:true})
  try{
    throwIfAborted(signal)
    let snapshot=await native.startChat({...route,requestId})
    throwIfAborted(signal)
    // Local correlation ID only; never a gateway billing reference.
    yield {type:'message_start',message:{id:requestId,model:route.model},deliveryMode:'stream'}
    let opened=false
    for(;;){
      throwIfAborted(signal)
      if(snapshot.id!==requestId||typeof snapshot.text!=='string'||snapshot.text.length>524288||
        !snapshot.text.startsWith(received))throw Error('HARNESS_STREAM_INVALID')
      const delta=snapshot.text.slice(received.length)
      received=snapshot.text
      if(delta){
        if(!opened){opened=true;yield {type:'content_block_start',index:0,content_block:{type:'text',text:''}}}
        yield {type:'content_block_delta',index:0,delta:{type:'text_delta',text:delta}}
      }
      if(snapshot.state==='done'){
        if(!opened)throw Error('HARNESS_EMPTY_RESPONSE')
        yield {type:'content_block_stop',index:0}
        // A local SDK completion is not provider token accounting or a known stop reason.
        complete=true
        yield {type:'message_stop'}
        return
      }
      if(snapshot.state==='cancelled')throw getAbortReason(signal)
      if(snapshot.state==='error')throw Error('Harness: '+(snapshot.error||'SDK_CHAT_FAILED'))
      if(snapshot.state!=='running'||Date.now()>deadline)throw Error('HARNESS_TIMEOUT_OR_INVALID_STATE')
      await pause(150)
      throwIfAborted(signal)
      snapshot=await native.pollChat({requestId})
    }
  }finally{
    signal.removeEventListener('abort',cancel)
    if(!complete)cancel()
  }
}

import type { HarnessExtensions } from './extensions.js'
import type { MessageStreamEvent, MessageUsage, TextCitation } from '../api/types.js'
import { throwIfAborted } from '../../utils/abort.js'
export type HarnessChatRoute = {profileId:string; baseUrl:string; mode:string; model:string; prompt:string; thinking?:boolean; search?:boolean; conversationId?:string; readTool?:boolean; workspaceText?:string; writeTool?:boolean; extensions?:HarnessExtensions}
type Snapshot={id:string;state:'running'|'done'|'error'|'cancelled';text:string;error:string;thinking?:string;usage?:unknown;citations?:unknown[];finishReason?:string}
type NativeChat={
  startChat(options:HarnessChatRoute & {requestId:string}):Promise<Snapshot>
  pollChat(options:{requestId:string}):Promise<Snapshot>
  cancelChat(options:{requestId:string}):Promise<void>
  forgetSessions(options:{conversationId?:string}):Promise<void>
}
function nativeChat():NativeChat|undefined {
  return (window as Window & {Capacitor?:{Plugins?:{ChatDemoHarness?:NativeChat}}}).Capacitor?.Plugins?.ChatDemoHarness
}
export async function forgetHarnessSessions(conversationId?:string):Promise<void>{
  const native=nativeChat()
  if(native?.forgetSessions)await native.forgetSessions(conversationId===undefined?{}:{conversationId})
}
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
export async function* streamHarnessChat(route:HarnessChatRoute,signal:AbortSignal,normalize?:{usage:(value:unknown)=>MessageUsage|undefined;citation:(value:unknown)=>TextCitation|null}):AsyncGenerator<MessageStreamEvent>{
  const native=nativeChat()
  if(!native?.startChat||!native.pollChat||!native.cancelChat)throw Error('HARNESS_BRIDGE_UNAVAILABLE')
  const requestId=crypto.randomUUID()
  const cancel=()=>{void native.cancelChat({requestId}).catch(()=>{})}
  let complete=false
  let received='',thought=''
  const deadline=Date.now()+(route.readTool?(route.extensions?.maxCalls===8?1340000:680000):200000)
  signal.addEventListener('abort',cancel,{once:true})
  try{
    throwIfAborted(signal)
    let snapshot=await native.startChat({...route,requestId})
    throwIfAborted(signal)
    // Local correlation ID only; never a gateway billing reference.
    yield {type:'message_start',message:{id:requestId,model:route.model},deliveryMode:'stream'}
    let opened=false,thinkingOpened=false,thinkingClosed=false
    for(;;){
      throwIfAborted(signal)
      if(snapshot.id!==requestId||typeof snapshot.text!=='string'||snapshot.text.length>524288||
        !snapshot.text.startsWith(received))throw Error('HARNESS_STREAM_INVALID')
      const reasoning=snapshot.thinking??''
      if(typeof reasoning!=='string'||reasoning.length>524288||!reasoning.startsWith(thought))throw Error('HARNESS_THINKING_INVALID')
      const thoughtDelta=reasoning.slice(thought.length)
      thought=reasoning
      if(thoughtDelta){
        if(thinkingClosed)throw Error('HARNESS_THINKING_ORDER')
        if(!thinkingOpened){thinkingOpened=true;yield {type:'content_block_start',index:1,content_block:{type:'thinking',thinking:'',signature:''}}}
        yield {type:'content_block_delta',index:1,delta:{type:'thinking_delta',thinking:thoughtDelta}}
      }
      const delta=snapshot.text.slice(received.length)
      received=snapshot.text
      if(delta){
        if(thinkingOpened&&!thinkingClosed){thinkingClosed=true;yield {type:"content_block_stop",index:1}}
        if(!opened){opened=true;yield {type:'content_block_start',index:0,content_block:{type:'text',text:''}}}
        yield {type:'content_block_delta',index:0,delta:{type:'text_delta',text:delta}}
      }
      if(snapshot.state==='done'){
        if(!opened)throw Error('HARNESS_EMPTY_RESPONSE')
        for(const raw of snapshot.citations??[]){const citation=normalize?.citation(raw);if(citation)yield {type:'content_block_delta',index:0,delta:{type:'citations_delta',citation}}}
        yield {type:'content_block_stop',index:0}
        if(thinkingOpened&&!thinkingClosed)yield {type:'content_block_stop',index:1}
        const usage=normalize?.usage(snapshot.usage)
        const reason=snapshot.finishReason
        if(reason==='end_turn'||reason==='max_tokens'||reason==='refusal'){
          yield {type:'message_delta',delta:{stop_reason:reason,stop_sequence:null},usage}
        }else if(usage)yield {type:'message_usage',usage}
        complete=true
        yield {type:'message_stop'}
        return
      }
      if(snapshot.state==='cancelled')throw Error('HARNESS_CANCELLED')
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

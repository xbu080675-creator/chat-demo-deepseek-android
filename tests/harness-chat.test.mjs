import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
const hook=registerHooks({resolve(specifier,context,next){
  if(specifier.startsWith('.')&&specifier.endsWith('.js')&&context.parentURL?.includes('/src/')){
    const candidate=new URL(specifier.slice(0,-3)+'.ts',context.parentURL)
    if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(specifier,context)
}})
const {streamHarnessChat}=await import('../src/services/harness/chat.ts')
hook.deregister()
const route={profileId:'fixture',baseUrl:'https://example.invalid/v1',mode:'openai',model:'fixture',prompt:'你好'}
function fixture(states){
  let id, starts=0, cancellations=0, polls=0
  Object.defineProperty(globalThis,'window',{configurable:true,value:{Capacitor:{Plugins:{ChatDemoHarness:{
    startChat:async options=>{starts++;id=options.requestId;assert.equal(options.prompt,'你好');assert.equal('apiKey' in options,false);return {id,state:'running',text:'',error:''}},
    pollChat:async options=>{assert.equal(options.requestId,id);polls++;return {id,error:'',...states.shift()}},
    cancelChat:async options=>{if(options.requestId===id)cancellations++}
  }}}}})
  return {get starts(){return starts},get cancellations(){return cancellations},get polls(){return polls}}
}
test('streams actual text snapshots once, without synthetic usage or duplicate text',async()=>{
  const f=fixture([{state:'running',text:'你好'},{state:'done',text:'你好，世界'}])
  const events=[]
  for await(const event of streamHarnessChat(route,new AbortController().signal))events.push(event)
  assert.deepEqual(events.map(e=>e.type),['message_start','content_block_start','content_block_delta','content_block_delta','content_block_stop','message_stop'])
  assert.equal(events.filter(e=>e.type==='content_block_delta').map(e=>e.delta.text).join(''),'你好，世界')
  assert.equal(f.starts,1);assert.equal(f.cancellations,0)
  assert.equal(events[0].message.usage,undefined)
})
test('failed stream retains partial events, never retries',async()=>{
  const f=fixture([{state:'error',text:'部分',error:'HTTP_401'}])
  const events=[]
  await assert.rejects(async()=>{for await(const e of streamHarnessChat(route,new AbortController().signal))events.push(e)},/HTTP_401/)
  assert.ok(events.some(e=>e.type==='content_block_delta'&&e.delta.text==='部分'))
  assert.equal(f.starts,1);assert.equal(f.cancellations,1)
})
test('stopping a request cancels its native ID and does not poll again',async()=>{
  const f=fixture([{state:'running',text:'部分'},{state:'done',text:'部分完成'}])
  const controller=new AbortController()
  await assert.rejects(async()=>{for await(const e of streamHarnessChat(route,controller.signal)){
    if(e.type==='content_block_delta')controller.abort()
  }},/abort/i)
  assert.equal(f.starts,1);assert.equal(f.polls,1);assert.ok(f.cancellations>=1)
})
test('rejects rewritten snapshots instead of appending incorrect text',async()=>{
  const f=fixture([{state:'running',text:'原文'},{state:'done',text:'不同'}])
  await assert.rejects(async()=>{for await(const e of streamHarnessChat(route,new AbortController().signal)){void e}},/HARNESS_STREAM_INVALID/)
  assert.equal(f.starts,1);assert.equal(f.cancellations,1)
})


test('relays reported reasoning, citations, usage and length stop without inventing counts',async()=>{
  const usage={input_tokens:13,output_tokens:5,cache_read_input_tokens:0,cache_creation_input_tokens:0,reportedTokens:{input:13,output:5,total:18}}
  fixture([{state:'running',text:'',thinking:'思考摘要'},{state:'done',text:'结果',thinking:'思考摘要',finishReason:'max_tokens',usage,citations:[{url:'https://example.org/'}]}])
  const events=[]
  for await(const e of streamHarnessChat({...route,thinking:true,search:true},new AbortController().signal,{usage:v=>v,citation:v=>({...v,type:'web_search_result_location',title:null,cited_text:'',encrypted_index:''})}))events.push(e)
  assert.equal(events.filter(e=>e.type==='content_block_delta'&&e.delta.type==='thinking_delta').map(e=>e.delta.thinking).join(''),'思考摘要')
  assert.equal(events.find(e=>e.type==='message_delta').delta.stop_reason,'max_tokens')
  assert.deepEqual(events.find(e=>e.type==='message_delta').usage,usage)
  assert.equal(events.find(e=>e.type==='content_block_delta'&&e.delta.type==='citations_delta').delta.citation.url,'https://example.org/')
})
test('reported usage without finish reason remains usage only',async()=>{
  const usage={input_tokens:2,output_tokens:1,cache_read_input_tokens:0,cache_creation_input_tokens:0,reportedTokens:{output:1}}
  fixture([{state:'done',text:'你好',usage}])
  const events=[]
  for await(const e of streamHarnessChat(route,new AbortController().signal,{usage:v=>v,citation:()=>null}))events.push(e)
  assert.deepEqual(events.find(e=>e.type==='message_usage').usage,usage)
  assert.equal(events.some(e=>e.type==='message_delta'),false)
})

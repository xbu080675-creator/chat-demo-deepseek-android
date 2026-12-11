import test from 'node:test'
import assert from 'node:assert/strict'
import { validateHarnessTasks, readHarnessTasks, readTaskArtifact, exportTaskArtifact } from '../src/services/harness/tasks.ts'
const base={id:'task-1',mode:'read-tool',createdAt:10,updatedAt:30,sequence:3,state:'done',events:[
  {seq:1,at:10,kind:'task-started',state:'running'},
  {seq:2,at:20,kind:'tool-awaiting-approval',state:'waiting-approval'},
  {seq:3,at:30,kind:'task-done',state:'done'}
]}
test('preserves ordered native state metadata, discards unexpected payload fields',()=>{
  const result=validateHarnessTasks({tasks:[{...base,prompt:'secret',events:base.events.map(e=>({...e,arguments:'private'}))}]})
  assert.deepEqual(result,[base])
})
test('rejects duplicate task IDs, reversed or gapped sequences, inconsistent terminal state and oversized histories',()=>{
  for(const tasks of [[base,base],[{...base,events:base.events.slice().reverse()}],[{...base,events:[base.events[0],base.events[2]]}],[{...base,state:'running'}],Array.from({length:25},()=>base)]){
    assert.throws(()=>validateHarnessTasks({tasks}),/TASK_/)
  }
})
test('permits truncated bounded history with monotonic remaining sequence',()=>{
  assert.deepEqual(validateHarnessTasks({tasks:[{...base,events:base.events.slice(1)}]})[0].events,base.events.slice(1))
})
test('reads only explicitly selected conversation and does not submit any task',async()=>{
  let received
  Object.defineProperty(globalThis,'window',{configurable:true,value:{Capacitor:{Plugins:{ChatDemoHarness:{
    taskHistory:async options=>{received=options;return {tasks:[base]}}
  }}}}})
  assert.deepEqual(await readHarnessTasks('session-a'),[base])
  assert.deepEqual(received,{conversationId:'session-a'})
  await assert.rejects(readHarnessTasks(''),/TASK_CONVERSATION_REQUIRED/)
})

test('reads and saves only the explicit artifact with the native picker and recognizes cancellation',async()=>{
  let seen=[]
  Object.defineProperty(globalThis,'window',{configurable:true,value:{Capacitor:{Plugins:{ChatDemoHarness:{
    readTaskArtifact:async options=>{seen.push(options);return {name:'chatdemo-output.txt',text:'生成内容'}},
    exportTaskArtifact:async options=>{seen.push(options);return {saved:false}}
  }}}}})
  assert.deepEqual(await readTaskArtifact('session-a','task-1'),{name:'chatdemo-output.txt',text:'生成内容'})
  assert.equal(await exportTaskArtifact('session-a','task-1'),false)
  assert.deepEqual(seen,[{conversationId:'session-a',taskId:'task-1'},{conversationId:'session-a',taskId:'task-1'}])
  await assert.rejects(exportTaskArtifact('session-a','../escape'),/ARTIFACT_/)
  await assert.rejects(readTaskArtifact('','task-1'),/ARTIFACT_/)
})

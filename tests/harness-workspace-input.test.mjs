import test from 'node:test'
import assert from 'node:assert/strict'
import { readWorkspaceText, WORKSPACE_TEXT_LIMIT } from '../src/services/harness/workspaceInput.ts'
const file=(bytes,name='example.txt')=>({name,size:bytes.length,arrayBuffer:async()=>Uint8Array.from(bytes).buffer})
test('selected text accepts UTF-8 and preserves the contents',async()=>{
  const text='中文\nhello'
  assert.deepEqual(await readWorkspaceText(file(new TextEncoder().encode(text))),{name:'example.txt',text})
})
test('rejects oversized, empty, binary or invalid UTF-8 inputs',async()=>{
  for(const bytes of [new Uint8Array(WORKSPACE_TEXT_LIMIT+1),[],[0xff],[0x61,0],[32]]){
    await assert.rejects(readWorkspaceText(file(bytes)))
  }
})
test('does not trust the advertised size',async()=>{
  await assert.rejects(readWorkspaceText({name:'x',size:1,arrayBuffer:async()=>new Uint8Array(9000).buffer}),/WORKSPACE_FILE_LIMIT/)
})

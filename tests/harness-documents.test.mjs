import test from 'node:test'
import assert from 'node:assert/strict'
import {validateLibrary,selectedDocuments,readDocumentFile,loadMcpPresets,saveMcpPresets} from '../src/services/harness/extensions.ts'
test('selects only document entries using stable safe aliases and original content',()=>{
 const entries=validateLibrary([{id:'abc',name:'中文.txt',text:'one\ntwo',kind:'document'},{id:'secret',name:'private',text:'unselected',kind:'knowledge'}])
 assert.deepEqual(selectedDocuments(entries,['abc']),[{alias:'doc-abc.txt',title:'中文.txt',text:'one\ntwo'}])
 assert.throws(()=>selectedDocuments(entries,['secret']));assert.throws(()=>selectedDocuments(entries,['abc','abc']))
 const big=Array.from({length:5},(_,i)=>({id:'file'+i,name:'a',text:'x'.repeat(65536),kind:'document'}))
 assert.throws(()=>selectedDocuments(validateLibrary(big),big.map(x=>x.id)))
})
test('document import accepts larger text but rejects invalid UTF-8 and dishonest size',async()=>{
 const a=new TextEncoder().encode('中文'.repeat(2000))
 assert.equal((await readDocumentFile({name:'a',size:a.byteLength,arrayBuffer:async()=>a.buffer})).text.length,4000)
 await assert.rejects(readDocumentFile({name:'a',size:1,arrayBuffer:async()=>a.buffer}))
 await assert.rejects(readDocumentFile({name:'a',size:1,arrayBuffer:async()=>Uint8Array.of(255).buffer}))
})
test('MCP presets persist only validated URL and allowed names, no credentials',()=>{
 const storage=new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}})
 saveMcpPresets([{name:'Search',url:'https://example.com/mcp',tools:['lookup']}])
 assert.deepEqual(loadMcpPresets(),[{name:'Search',url:'https://example.com/mcp',tools:['lookup']}])
 assert.throws(()=>saveMcpPresets([{name:'bad',url:'https://user:pass@example.com/mcp',tools:['lookup']}]))
})

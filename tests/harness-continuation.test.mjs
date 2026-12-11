import test from 'node:test'
import assert from 'node:assert/strict'
import {selectedWebUrls,saveOutputToLibrary,loadLibrary} from '../src/services/harness/extensions.ts'
test('exact selected HTTPS URLs, no arbitrary URL or explicit private literal',()=>{
 assert.deepEqual(selectedWebUrls('https://example.com/a\nhttps://example.com/a\nhttps://example.org/b'),['https://example.com/a','https://example.org/b'])
 for(const u of ['http://example.com','https://127.0.0.1/a','https://foo.local','https://a:b@example.com','https://example.com:444','https://example.com/#fragment'])assert.throws(()=>selectedWebUrls(u))
})
test('completed output copied without overwriting earlier library entries',()=>{
 const storage=new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}})
 const a=saveOutputToLibrary('out.txt','original'),b=saveOutputToLibrary('out.txt','edited')
 assert.notEqual(a.id,b.id);assert.deepEqual(loadLibrary().map(e=>e.text),['original','edited'])
})

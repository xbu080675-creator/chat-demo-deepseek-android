import test from 'node:test'
import assert from 'node:assert/strict'
import { migrateVault, saveVault, LEGACY_API_KEYS } from '../src/services/apiVault.ts'

const doc = JSON.stringify({ activeProfileId:'b', profiles:[{id:'a',apiKey:'fixture-one'},{id:'b',apiKey:'fixture-two'}] })
function fixture() {
  const data=new Map(LEGACY_API_KEYS.map(k=>[k,'legacy']))
  let saved
  let writes=0
  const vault={
    async read(){return saved===undefined?{exists:false}:{exists:true,document:saved}},
    async write({document,createOnly}){if(createOnly&&saved!==undefined)throw Error('exists');saved=document;writes++;return{saved:true}},
  }
  const storage={getItem:k=>data.get(k)??null,removeItem:k=>data.delete(k)}
  return {vault,storage,data,get writes(){return writes}}
}
test('migrate all profiles only after verified readback; restart uses committed vault',async()=>{
  const f=fixture()
  assert.deepEqual(await migrateVault(f.vault,f.storage,()=>doc,JSON.parse),JSON.parse(doc))
  assert.equal(f.data.size,0)
  assert.deepEqual(await migrateVault(f.vault,f.storage,()=>{throw Error('legacy read')},JSON.parse),JSON.parse(doc))
  assert.equal(f.writes,1)
})
test('failed readback leaves legacy intact',async()=>{
  const f=fixture()
  f.vault.write=async()=>({saved:true})
  await assert.rejects(migrateVault(f.vault,f.storage,()=>doc,JSON.parse),/VERIFY/)
  assert.equal(f.data.size,LEGACY_API_KEYS.length)
})
test('corrupt existing vault never overwrites legacy or creates a new vault',async()=>{
  const f=fixture()
  f.vault.read=async()=>{throw Error('integrity')}
  await assert.rejects(migrateVault(f.vault,f.storage,()=>doc,JSON.parse),/integrity/)
  assert.equal(f.writes,0)
  assert.equal(f.data.size,LEGACY_API_KEYS.length)
})
test('interrupted legacy cleanup is retried without creating a new vault',async()=>{
  const f=fixture()
  const old=f.storage.removeItem
  f.storage.removeItem=()=>{throw Error('blocked')}
  await assert.rejects(migrateVault(f.vault,f.storage,()=>doc,JSON.parse),/blocked/)
  f.storage.removeItem=old
  await migrateVault(f.vault,f.storage,()=>{throw Error('legacy read')},JSON.parse)
  assert.equal(f.writes,1);assert.equal(f.data.size,0)
})
test('failed native save does not fall back',async()=>{
  await assert.rejects(saveVault({write:async()=>({saved:false})},doc),/SAVE_FAILED/)
})

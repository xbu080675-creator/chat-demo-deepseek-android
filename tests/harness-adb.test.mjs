import test from 'node:test'
import assert from 'node:assert/strict'
import {adbPort,pairLocalAdb,connectLocalAdb,readLocalAdbDisplay,disconnectLocalAdb} from '../src/services/harness/extensions.ts'
test('local ADB validates numeric ports and pairs without a host parameter',async()=>{
 for(const p of ['127.0.0.1:5555','1023','65536','5e3',' 5555'])assert.throws(()=>adbPort(p))
 const calls=[]
 Object.defineProperty(globalThis,'window',{configurable:true,value:{Capacitor:{Plugins:{ChatDemoAdb:{
 pair:async p=>{calls.push(p);return {status:'paired'}},connect:async p=>{calls.push(p);return {status:'connected'}},
 readDisplay:async p=>{calls.push(p);return {status:'connected',backend:'adb',displaySize:'Physical size: 1080x2400',displayDensity:'Physical density: 420'}},
 disconnect:async p=>{calls.push(p);return {status:'disconnected'}}
 }}}}})
 await assert.rejects(pairLocalAdb('5555','not-code'))
 assert.equal(await pairLocalAdb('37000','123456'),'paired')
 assert.equal(await connectLocalAdb('38000'),'connected')
 assert.match(await readLocalAdbDisplay(),/Physical size: 1080x2400/)
 assert.equal(await disconnectLocalAdb(),'disconnected')
 assert.deepEqual(calls,[{port:37000,code:'123456',confirmed:true},{port:38000,confirmed:true},{confirmed:true},{confirmed:true}])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { initialRuntimeAction, runtimeSetupProgress } from '../src/services/harness/setup.ts'

const fresh = { bundled: true, installedRuntime: false, busy: false, runtimeState: 'idle' }
test('first run only offers a choice; an installed runtime never starts another installation', () => {
  assert.equal(initialRuntimeAction(fresh, null, false, 'direct'), 'choose')
  assert.equal(initialRuntimeAction({...fresh,busy:true}, null, false, 'direct'), 'wait')
  assert.equal(initialRuntimeAction({...fresh,installedRuntime:true,busy:true}, null, false, 'direct'), 'continue')
  assert.equal(initialRuntimeAction(fresh, 'direct', false, 'direct'), 'continue')
  assert.equal(initialRuntimeAction(fresh, null, true, 'direct'), 'continue')
  assert.equal(initialRuntimeAction(fresh, 'local', true, 'harness'), 'choose')
  assert.equal(initialRuntimeAction(null, null, false, 'direct'), 'continue')
  assert.equal(initialRuntimeAction({...fresh,bundled:false}, null, false, 'harness'), 'continue')
})
test('progress uses actual bytes; an unfinished verification cannot report readiness', () => {
  assert.deepEqual(runtimeSetupProgress(null,false),{ready:false,failed:false,total:0,completed:0})
  assert.deepEqual(runtimeSetupProgress({...fresh,busy:true,runtimeState:'installing',totalBytes:100,completedBytes:120},false),{ready:false,failed:false,total:100,completed:100})
  assert.deepEqual(runtimeSetupProgress({...fresh,busy:true,runtimeState:'sdk-smoke',totalBytes:100,completedBytes:100},false),{ready:false,failed:false,total:0,completed:0})
  assert.equal(runtimeSetupProgress({...fresh,runtimeState:'smoke-passed',busy:true},false).ready,false)
  assert.equal(runtimeSetupProgress({...fresh,runtimeState:'smoke-passed'},false).ready,true)
  assert.equal(runtimeSetupProgress({...fresh,runtimeState:'smoke-passed'},true).ready,false)
  assert.equal(runtimeSetupProgress({...fresh,runtimeState:'cancelled'},false).failed,true)
})

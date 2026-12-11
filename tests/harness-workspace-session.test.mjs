import test from 'node:test'
import assert from 'node:assert/strict'
import {getWorkspaceSession,updateWorkspaceSession,finishWorkspaceTurn,clearWorkspaceSession,retainedExtensions} from '../src/services/harness/workspaceSession.ts'

test('workspace keeps conversation file selections but consumes per-turn secrets and actions',()=>{
  clearWorkspaceSession()
  const docs=[{alias:'doc-a.txt',title:'A',text:'fixture'}]
  updateWorkspaceSession(null,{writeTool:true,workspaceText:{name:'a.txt',text:'one'},extensions:{documents:docs,maxCalls:8,localMcp:true,outputSeed:'old',researchKey:'secret',mcpBearer:'secret',shellCommand:'pwd'}})
  finishWorkspaceTurn(null,'a')
  assert.equal(getWorkspaceSession(null).writeTool,false)
  const a=getWorkspaceSession('a')
  assert.equal(a.writeTool,true)
  assert.equal(a.workspaceText.text,'one')
  assert.deepEqual(a.extensions.documents,docs)
  assert.equal(a.extensions.localMcp,true)
  assert.equal(a.extensions.researchKey,undefined)
  assert.equal(a.extensions.outputSeed,undefined)
  assert.equal(a.extensions.shellCommand,undefined)
  assert.equal(getWorkspaceSession('b').workspaceText,null)
  finishWorkspaceTurn('a','a')
  assert.deepEqual(getWorkspaceSession('a').extensions.documents,docs)
  clearWorkspaceSession('a')
  assert.equal(getWorkspaceSession('a').workspaceText,null)
  assert.equal(retainedExtensions({mcpBearer:'secret'}).mcpBearer,undefined)
  clearWorkspaceSession()
})

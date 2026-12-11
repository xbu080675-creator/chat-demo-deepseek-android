import test from 'node:test'
import assert from 'node:assert/strict'
import {parseSkillName,validateLibrary,retrieveKnowledge,mcpConfig,shellCommands} from '../src/services/harness/extensions.ts'
test('recognizes a local SKILL.md and rejects traversal names',()=>{
 assert.equal(parseSkillName('---\nname: sample-skill\ndescription: Test\n---\nHello'),'sample-skill')
 assert.throws(()=>parseSkillName('---\nname: ../secret\ndescription: Test\n---'))
})
test('retrieves only matching knowledge with sources, never skill bodies',()=>{
 const entries=validateLibrary([{id:'a',name:'课程.txt',kind:'knowledge',text:'卡尔曼滤波器\n预测和更新\n误差协方差'},{id:'b',name:'skill.md',kind:'skill',text:'---\nname: sample-skill\ndescription: 卡尔曼\n---\n秘密'}])
 const found=retrieveKnowledge(entries,'卡尔曼滤波器')
 assert.match(found,/课程.txt/);assert.match(found,/预测/);assert.doesNotMatch(found,/秘密/);assert.equal(retrieveKnowledge(entries,'unrelated'),'')
})
test('requires explicit HTTPS MCP endpoint and exact names',()=>{
 assert.deepEqual(mcpConfig('https://example.com/mcp','lookup, search'),{mcpUrl:'https://example.com/mcp',mcpTools:['lookup','search']})
 for(const url of ['http://example.com/mcp','https://a:b@example.com/mcp','https://example.com/mcp?token=x'])assert.throws(()=>mcpConfig(url,'lookup'))
 assert.throws(()=>mcpConfig('https://example.com/mcp','../bad'))
 assert.ok(shellCommands.includes('node --version'));assert.ok(!shellCommands.includes('sh'))
})

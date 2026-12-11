import test from 'node:test'
import assert from 'node:assert/strict'
import {validateMcpBearer,validateShellCommand,discoverMcp} from '../src/services/harness/extensions.ts'
test('MCP bearer is explicit and separate from URL and presets',async()=>{
 const calls=[]
 Object.defineProperty(globalThis,'window',{configurable:true,value:{Capacitor:{Plugins:{ChatDemoHarness:{discoverMcp:async x=>{calls.push(x);return {server:'fixture',protocol:'2025-06-18',tools:[]}}}}}}})
 assert.equal(validateMcpBearer('fixture-token'),'fixture-token')
 for(const x of ['short','a b c d e f','token\r\nheader'])assert.throws(()=>validateMcpBearer(x))
 await discoverMcp('https://example.com/mcp','fixture-token');await discoverMcp('https://example.com/mcp')
 assert.deepEqual(calls,[{url:'https://example.com/mcp',bearer:'fixture-token'},{url:'https://example.com/mcp'}])
})
test('custom command retains exact content and enforces byte limits',()=>{
 const cmd="python3 -c 'print(2+2)'"
 assert.equal(validateShellCommand(cmd),cmd)
 for(const x of ['', ' ', 'a\0b', 'x'.repeat(4097)])assert.throws(()=>validateShellCommand(x))
})

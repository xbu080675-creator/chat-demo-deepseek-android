// Real upstream SDK + real upstream Agent loop, with a deterministic local fake
// provider. No user profile, user key, model-generated command or external API.
// This validates Linux host integration, NOT Android execution.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const lock = JSON.parse(await readFile(new URL('./upstream.json', import.meta.url), 'utf8'))
const install = resolve(process.argv[2])
for (const name of lock.packages) {
  const manifest = JSON.parse(await readFile(join(install,'node_modules',name,'package.json'),'utf8'))
  assert.equal(manifest.version, lock.version, name)
}
const { DeepSeekHarness } = await import(pathToFileURL(join(install,'node_modules/@deepseek-ai/dsh-sdk-client/lib/index.js')).href)
const root = await mkdtemp(join(tmpdir(),'chatdemo-dsh-smoke-'))
const calls = []
const receivedPrompts = []
let readFixture=false,readFixtureCalls=0,extensionFixture=false,extensionFixtureCalls=0;
const marker = 'HARNESS_SMOKE_OK'
const model = 'chatdemo-smoke-model'
const key = 'A'.repeat(43)
const server = createServer(async (req,res) => {
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 2*1024*1024) throw Error('fixture input limit')
      chunks.push(chunk)
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname
    const anthropic = pathname === '/anthropic/v1/messages'
    const openai = pathname === '/openai/v1/chat/completions'
    if (req.method !== 'POST' || !(anthropic || openai) || body.model !== model ||
        !(anthropic ? req.headers['x-api-key'] === key : req.headers.authorization === 'Bearer '+key)) {
      console.error('fixture rejected', { method: req.method, pathname, modelMatches: body.model === model, apiKeyMatches: req.headers['x-api-key'] === key, bearerMatches: req.headers.authorization === 'Bearer '+key })
      res.writeHead(400,{'content-type':'application/json'}).end('{"error":{"message":"unexpected fixture request"}}')
      return
    }
    calls.push(anthropic?'anthropic':'openai')
    receivedPrompts.push(JSON.stringify(body.messages))
    res.writeHead(200,{'content-type':'text/event-stream'})
    const data = value => res.write('data: '+JSON.stringify(value)+'\n\n')
    const event = value => res.write('event: '+value.type+'\ndata: '+JSON.stringify(value)+'\n\n')
    if(extensionFixture&&openai){
      const chunk=(delta,finish_reason=null)=>({id:'chatcmpl_extension',object:'chat.completion.chunk',created:1,model,choices:[{index:0,delta,finish_reason}]})
      extensionFixtureCalls++
      if(extensionFixtureCalls===1){
        assert.ok(body.tools.some(t=>t.function?.name==='skill'),'actual SDK skill loader advertised')
        data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_skill',type:'function',function:{name:'skill',arguments:JSON.stringify({name:'mobile-fixture'})}}]}));data(chunk({},'tool_calls'))
      }else if(extensionFixtureCalls===2){
        const skill=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_skill')
        assert.ok(skill&&JSON.stringify(skill.content).includes('MOBILE_SKILL_INSTRUCTIONS'),'actual imported skill content')
        data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_knowledge',type:'function',function:{name:'read',arguments:JSON.stringify({file_path:'chatdemo-knowledge.txt'})}}]}));data(chunk({},'tool_calls'))
      }else{
        const knowledge=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_knowledge')
        assert.ok(knowledge&&JSON.stringify(knowledge.content).includes('MOBILE_KNOWLEDGE_FIXTURE'),'actual local knowledge file content')
        if(extensionFixtureCalls===3){
          assert.ok(body.tools.some(t=>t.function?.name==='glob')&&body.tools.some(t=>t.function?.name==='grep'),'actual SDK file search advertised')
          data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_glob',type:'function',function:{name:'glob',arguments:JSON.stringify({path:'documents',pattern:'*.txt'})}}]}));data(chunk({},'tool_calls'))
        }else if(extensionFixtureCalls===4){
          const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_glob');assert.ok(result&&JSON.stringify(result.content).includes('doc-fixture.txt'),'actual document discovery')
          data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_grep',type:'function',function:{name:'grep',arguments:JSON.stringify({path:'documents',pattern:'MOBILE_DOC_NEEDLE'})}}]}));data(chunk({},'tool_calls'))
        }else if(extensionFixtureCalls===5){
          const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_grep');assert.ok(result&&JSON.stringify(result.content).includes('MOBILE_DOC_NEEDLE'),'actual document search')
          data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_doc',type:'function',function:{name:'read',arguments:JSON.stringify({file_path:'documents/doc-fixture.txt',offset:2,limit:1})}}]}));data(chunk({},'tool_calls'))
        }else{
          assert.equal(extensionFixtureCalls,6);const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_doc');assert.ok(result&&JSON.stringify(result.content).includes('MOBILE_DOC_NEEDLE')&&!JSON.stringify(result.content).includes('FIRST_LINE_ONLY'),'actual document pagination')
          data(chunk({role:'assistant',content:marker}));data(chunk({},'stop'))
        }
      }
      res.write('data: [DONE]\n\n');res.end();return
    }
    if(readFixture&&openai){
      const chunk=(delta,finish_reason=null)=>({id:'chatcmpl_read',object:'chat.completion.chunk',created:1,model,choices:[{index:0,delta,finish_reason}]})
      readFixtureCalls++
      if(readFixtureCalls===1){
        assert.ok(body.tools.some(t=>t.function?.name==='read')&&body.tools.some(t=>t.function?.name==='write'),'upstream read and write tools advertised')
        data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_runtime_read',type:'function',function:{name:'read',arguments:'{"file_path":"chatdemo-runtime-info.txt"}'}}]}))
        data(chunk({},'tool_calls'))
      }else if(readFixtureCalls===2){
        const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_runtime_read')
        assert.ok(result&&JSON.stringify(result.content).includes('CHATDEMO_RUNTIME_INFO'),'real upstream tool result')
        data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_selected_read',type:'function',function:{name:'read',arguments:'{"file_path":"chatdemo-selected-input.txt"}'}}]}));data(chunk({},'tool_calls'))
      }else if(readFixtureCalls===3){
        const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_selected_read')
        assert.ok(result&&JSON.stringify(result.content).includes('CHATDEMO_SELECTED_INPUT')&&JSON.stringify(result.content).includes('workspace-fixture-内容'),'real selected text result')
        data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_output_write',type:'function',function:{name:'write',arguments:JSON.stringify({file_path:'chatdemo-output.txt',content:'真实输出 fixture\n'})}}]}));data(chunk({},'tool_calls'))
      }else if(readFixtureCalls===4){
        const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_output_write')
        assert.ok(result&&JSON.stringify(result.content).includes('Created file')&&JSON.stringify(result.content).includes('chatdemo-output.txt'),'real SDK write result')
        assert.ok(body.tools.some(t=>t.function?.name==='edit'),'upstream edit tool advertised')
        data(chunk({role:'assistant',tool_calls:[{index:0,id:'call_output_edit',type:'function',function:{name:'edit',arguments:JSON.stringify({file_path:'chatdemo-output.txt',old_string:'fixture',new_string:'已修改'})}}]}));data(chunk({},'tool_calls'))
      }else{
        assert.equal(readFixtureCalls,5)
        const result=body.messages.find(m=>m.role==='tool'&&m.tool_call_id==='call_output_edit')
        assert.ok(result&&JSON.stringify(result.content).includes('has been updated successfully.'),'real SDK edit result')
        data(chunk({role:'assistant',content:marker}));data(chunk({},'stop'))
      }
      res.write('data: [DONE]\n\n');res.end();return
    }
    if (anthropic) {
      event({type:'message_start',message:{id:'msg_fixture',type:'message',role:'assistant',model,content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:3,output_tokens:1}}})
      event({type:'content_block_start',index:0,content_block:{type:'text',text:''}})
      event({type:'content_block_delta',index:0,delta:{type:'text_delta',text:marker}})
      event({type:'content_block_stop',index:0})
      event({type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:2}})
      event({type:'message_stop'})
    } else {
      const chunk = (delta,finish_reason=null,usage) => ({id:'chatcmpl_fixture',object:'chat.completion.chunk',created:1,model,choices:[{index:0,delta,finish_reason}],...(usage?{usage}:{})})
      data(chunk({role:'assistant',content:''}))
      data(chunk({content:marker}))
      data(chunk({},'stop',{prompt_tokens:3,completion_tokens:2,total_tokens:5}))
      res.write('data: [DONE]\n\n')
    }
    res.end()
  } catch { if (!res.headersSent) res.writeHead(400); res.end() }
})
try {
  await new Promise((ok,fail) => {server.once('error',fail);server.listen(0,'127.0.0.1',ok)})
  const port = server.address().port
  for (const [name,api] of [['openai','openai-completions'],['anthropic','anthropic-messages']]) {
    const cwd = join(root,name), home = join(cwd,'home'), workspace = join(cwd,'workspace')
    await mkdir(home,{recursive:true,mode:0o700}); await mkdir(workspace,{mode:0o700})
    const patch = join(cwd,'profile.patch.yml')
    const provider = 'chatdemo-smoke-'+name
    // JSON is valid YAML. Route is isolated in a disposable SDK home.
    await writeFile(patch,JSON.stringify([{id:'llm-pi-ai',config:{providers:{
      [provider]:{displayName:'Local fixture',apiKeyEnv:'CHATDEMO_FIXTURE_KEY',api,
        baseURL:'http://127.0.0.1:'+port+'/'+name+(name==='openai'?'/v1':''),
        models:[{id:model,input:['text'],contextWindow:8192,maxTokens:512}]}
    }}}]),{mode:0o600})
    const harness = new DeepSeekHarness({
      profile:'sdk',dshHome:home,processCwd:workspace,cwd:workspace,patches:[patch],provider,model,
      maxTokens:64,approvalRequests:true,onUserQuestion:async()=>({cancelled:true}),
      initializeTimeoutMs:45000,requestTimeoutMs:45000,shutdownTimeoutMs:10000,
      env:{PATH:process.env.PATH,HOME:home,TMPDIR:cwd,LANG:'C.UTF-8',
        DSH_TELEMETRY_DISABLED:'1',CHATDEMO_FIXTURE_KEY:key}
    })
    try {
      harness.client.start()
      harness.client.onRequest(async method => {
        if (method === 'approval/request') return {outcome:'rejected'}
        throw Error('Unexpected SDK request')
      })
      await harness.start()
      const result = await harness.run('Return the fixed smoke-test marker.')
      assert.equal(result.finalResponse,marker,api)
      assert.equal(calls.filter(p=>p===name).length,1,api+' request count')
      console.log(api+': real upstream SDK / Agent / local SSE round trip PASS')
    } finally { await harness.close() }
  }
  assert.deepEqual(calls,['openai','anthropic'])
  if (process.argv.includes('--verify-probe')) {
    for (const protocol of ['openai-completions','anthropic-messages']) {
      const output = await new Promise((ok,fail) => {
        const child = spawn(process.execPath,[fileURLToPath(new URL('./real-probe.mjs',import.meta.url)),install],
          {stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH,LANG:'C.UTF-8',HOME:root,TMPDIR:root}})
        let text = ''
        const timeout = setTimeout(()=>child.kill('SIGKILL'),120000)
        child.stdout.on('data', chunk => { if(text.length<65536)text+=chunk.toString('utf8') })
        child.stderr.resume()
        child.once('error',fail)
        child.once('close',code => { clearTimeout(timeout); code===0 ? ok(text) : fail(Error('SDK probe failed: '+code)) })
        child.stdin.end(JSON.stringify({port,token:key,model,protocol}))
      })
      assert.match(output,/CHATDEMO_REAL_API_PASS/)
      console.log(protocol+': isolated one-shot probe fixture PASS')
    }
    assert.deepEqual(calls,['openai','anthropic','openai','anthropic'])
    for(const protocol of ['openai-completions','anthropic-messages']){
      const output=await new Promise((ok,fail)=>{
        const child=spawn(process.execPath,[fileURLToPath(new URL('./real-probe.mjs',import.meta.url)),install],
          {stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH,LANG:'C.UTF-8',HOME:root,TMPDIR:root}})
        let text='';const timeout=setTimeout(()=>child.kill('SIGKILL'),120000)
        child.stdout.on('data',chunk=>{if(text.length<1048576)text+=chunk.toString('utf8')})
        child.stderr.resume();child.once('error',fail);child.once('close',code=>{clearTimeout(timeout);code===0?ok(text):fail(Error('SDK chat fixture failed: '+code))})
        child.stdin.end(JSON.stringify({port,token:key,model,protocol,prompt:JSON.stringify([{role:'user',content:'中文上下文 fixture first'},{role:'assistant',content:'fixture answer'},{role:'user',content:'Return the fixed marker.'}])}))
      })
      assert.match(output,/CHATDEMO_CHAT_RESULT /)
      assert.equal(Buffer.from(output.match(/CHATDEMO_CHAT_RESULT ([A-Za-z0-9+/=]+)/)[1],'base64').toString('utf8'),marker)
      console.log(protocol+': real SDK chat input / final result PASS')
    }
    assert.deepEqual(calls,['openai','anthropic','openai','anthropic','openai','anthropic'])
    const sessionDir=join(root,'persistent-session')
    await mkdir(sessionDir,{recursive:true,mode:0o700})
    async function persistentTurn(messages){
      return await new Promise((ok,fail)=>{
        const child=spawn(process.execPath,[fileURLToPath(new URL('./real-probe.mjs',import.meta.url)),install],
          {stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH,LANG:'C.UTF-8',HOME:root,TMPDIR:root}})
        let text='';const timeout=setTimeout(()=>child.kill('SIGKILL'),120000)
        child.stdout.on('data',chunk=>{if(text.length<1048576)text+=chunk.toString('utf8')})
        child.stderr.resume();child.once('error',fail);child.once('close',code=>{clearTimeout(timeout);code===0?ok(text):fail(Error('SDK persistent session fixture failed: '+code))})
        child.stdin.end(JSON.stringify({port,token:key,model,protocol:'openai-completions',sessionDir,routeKey:'a'.repeat(64),prompt:JSON.stringify({system:'Fixture',messages})}))
      })
    }
    const first=[{role:'user',content:'native session fixture first'}]
    assert.match(await persistentTurn(first),/CHATDEMO_SESSION_CREATED/)
    assert.match(await persistentTurn([...first,{role:'assistant',content:marker},{role:'user',content:'native session fixture second'}]),/CHATDEMO_SESSION_RESUMED/)
    assert.deepEqual(calls,['openai','anthropic','openai','anthropic','openai','anthropic','openai','openai'])
    readFixture=true
    const toolOutput=await new Promise((ok,fail)=>{
      const child=spawn(process.execPath,[fileURLToPath(new URL('./real-probe.mjs',import.meta.url)),install],{stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH,LANG:'C.UTF-8',HOME:root,TMPDIR:root}})
      let text='';const timeout=setTimeout(()=>child.kill('SIGKILL'),120000)
      child.stdout.on('data',chunk=>{if(text.length<1048576)text+=chunk.toString('utf8')})
      child.stderr.resume();child.once('error',fail);child.once('close',code=>{clearTimeout(timeout);code===0?ok(text):fail(Error('SDK read tool fixture failed: '+code))})
      child.stdin.end(JSON.stringify({port,token:key,model,protocol:'openai-completions',readTool:true,writeTool:true,workspaceText:'workspace-fixture-内容',prompt:JSON.stringify({system:'Fixture',messages:[{role:'user',content:'Read the runtime information and selected text files.'}]})}))
    })
    assert.equal(readFixtureCalls,5)
    assert.equal(Buffer.from(toolOutput.match(/CHATDEMO_OUTPUT_FILE ([A-Za-z0-9+/=]+)/)[1],'base64').toString('utf8'),'真实输出 已修改\n')
    assert.match(toolOutput,/CHATDEMO_REAL_API_PASS/)
    assert.equal(Buffer.from(toolOutput.match(/CHATDEMO_CHAT_RESULT ([A-Za-z0-9+/=]+)/)[1],'base64').toString('utf8'),marker)
    console.log('actual SDK read/write/edit tools -> two inputs -> verified edited file -> fifth model round PASS')
    readFixture=false;extensionFixture=true
    const extensionOutput=await new Promise((ok,fail)=>{
      const child=spawn(process.execPath,[fileURLToPath(new URL('./real-probe.mjs',import.meta.url)),install],{stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH,LANG:'C.UTF-8',HOME:root,TMPDIR:root}})
      let output='';const timer=setTimeout(()=>child.kill('SIGKILL'),120000)
      child.stdout.on('data',chunk=>{if(output.length<1048576)output+=chunk.toString('utf8')});child.stderr.resume();child.once('error',fail);child.once('close',code=>{clearTimeout(timer);code===0?ok(output):fail(Error('SDK extensions fixture failed: '+code+' '+output.slice(-500)))})
      child.stdin.end(JSON.stringify({port,token:key,model,protocol:'openai-completions',readTool:true,extensions:{maxCalls:8,documents:[{alias:'doc-fixture.txt',title:'fixture.txt',text:'FIRST_LINE_ONLY\nMOBILE_DOC_NEEDLE\nLAST_LINE_ONLY'}],skillName:'mobile-fixture',skillText:'---\nname: mobile-fixture\ndescription: Mobile fixture skill\n---\nMOBILE_SKILL_INSTRUCTIONS',knowledgeText:'[Source: fixture.txt | lines 1–1]\nMOBILE_KNOWLEDGE_FIXTURE'},prompt:JSON.stringify({system:'Fixture',messages:[{role:'user',content:'Load mobile-fixture and read selected knowledge.'}]})}))
    })
    assert.equal(extensionFixtureCalls,6);assert.match(extensionOutput,/CHATDEMO_REAL_API_PASS/)
    console.log('actual SDK skill -> knowledge -> glob -> grep -> paginated read PASS')
    for (const transcript of receivedPrompts.slice(4,6)) {
      assert.ok(transcript.includes('中文上下文'))
      assert.ok(transcript.includes('fixture answer'))
      assert.ok(transcript.includes('Return the fixed marker.'))
    }
  }
} finally {
  await new Promise(ok=>{server.close(ok);server.closeAllConnections()})
  await rm(root,{recursive:true,force:true})
}

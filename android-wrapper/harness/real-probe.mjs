// Controlled, explicitly requested real SDK text probe. The actual user key never
// enters this process: the native app relays one request with its vault credential.
import { mkdtemp, mkdir, writeFile, rm, readFile, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
let home, harness
try {
  const chunks=[];let size=0
  for await (const chunk of process.stdin) {
    size+=chunk.length;if(size>1048576)throw Error('INPUT_LIMIT');chunks.push(chunk)
  }
  const {port, token, model, protocol, prompt, sessionDir, routeKey} = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const chat=prompt!==undefined
  if(chat&&(typeof prompt!=='string'||!prompt.trim()||Buffer.byteLength(prompt)>131072))throw Error('INPUT_LIMIT')
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[A-Za-z0-9_-]{43}$/.test(token) ||
      typeof model !== 'string' || !model || model.length > 256 ||
      !['openai-completions','anthropic-messages'].includes(protocol)) throw Error('INVALID_CONFIG')
  const install = resolve(process.argv[2])
  const {DeepSeekHarness} = await import(pathToFileURL(join(install,'node_modules/@deepseek-ai/dsh-sdk-client/lib/index.js')).href)
  home = await mkdtemp(join(tmpdir(),'chatdemo-real-probe-'))
  let savedId, transcript, stateFile, previousDigest
  const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const persistent=chat&&typeof sessionDir==='string'&&sessionDir.startsWith('/')&&/^[a-f0-9]{64}$/.test(routeKey)
  const store=persistent?resolve(sessionDir):home
  const cwd = join(store,'workspace')
  const dshHome = join(store,'dsh')
  if(persistent){
    transcript=JSON.parse(prompt)
    if(!Array.isArray(transcript.messages)||typeof transcript.system!=='string'||!transcript.messages.length||
      transcript.messages.at(-1)?.role!=='user'||transcript.messages.some(m=>!['user','assistant'].includes(m?.role)||typeof m?.content!=='string'))throw Error('INVALID_TRANSCRIPT')
    previousDigest=digest(transcript.messages.slice(0,-1))
    stateFile=join(store,'accepted-session.json')
    try{
      const saved=JSON.parse(await readFile(stateFile,'utf8'))
      if(saved.routeKey===routeKey&&saved.history===previousDigest&&typeof saved.id==='string'&&saved.id.length<=256)savedId=saved.id
    }catch{}
    // Invalidate before execution. A crash, cancelled turn, edit, regeneration
    // or route change must not resume a mismatched hidden transcript.
    await rm(stateFile,{force:true})
    if(!savedId){await rm(dshHome,{recursive:true,force:true});await rm(cwd,{recursive:true,force:true})}
  }
  await mkdir(cwd,{mode:0o700,recursive:true}); await mkdir(dshHome,{mode:0o700,recursive:true})
  const patch = join(home,'profile.patch.yml'), provider = 'chatdemo-real-probe'
  const suffix = protocol === 'anthropic-messages' ? '/anthropic' : '/openai/v1'
  await writeFile(patch,JSON.stringify([{id:'llm-pi-ai',config:{providers:{
    [provider]:{displayName:'Native one-request relay',apiKeyEnv:'CHATDEMO_RELAY_TOKEN',api:protocol,
      baseURL:'http://127.0.0.1:'+port+suffix,models:[{id:model,input:['text'],contextWindow:8192,maxTokens:chat?2048:128}]}
  }}}]),{mode:0o600})
  harness = new DeepSeekHarness({profile:'sdk',dshHome,processCwd:cwd,cwd,patches:[patch],provider,model,
    maxTokens:chat?2048:64,approvalRequests:true,onUserQuestion:async()=>({cancelled:true}),
    initializeTimeoutMs:45000,requestTimeoutMs:110000,shutdownTimeoutMs:10000,
    env:{PATH:process.env.PATH,HOME:dshHome,TMPDIR:home,LANG:'C.UTF-8',DSH_TELEMETRY_DISABLED:'1',CHATDEMO_RELAY_TOKEN:token}})
  harness.client.start()
  harness.client.onRequest(async method => {
    if (method === 'approval/request') return {outcome:'rejected'}
    throw Error('Unexpected SDK request')
  })
  await harness.start()
  const instruction='Respond to the following conversation and its final user message as text only. Do not use tools or execute commands.\n'
  const result = savedId
    ? await (await harness.resumeSession(savedId)).run(instruction+JSON.stringify({system:transcript.system,messages:[transcript.messages.at(-1)]}))
    : await harness.run(chat?instruction+prompt:'Reply with a short plain text greeting only. Do not use any tools.')
  if (typeof result.finalResponse !== 'string' || !result.finalResponse.trim()) throw Error('EMPTY_RESPONSE')
  await harness.close(); harness=undefined
  if(persistent){
    if(typeof result.sessionId!=='string'||!result.sessionId||result.sessionId.length>256)throw Error('MISSING_SESSION_ID')
    const history=digest([...transcript.messages,{role:'assistant',content:result.finalResponse}])
    const temp=stateFile+'.new'
    await writeFile(temp,JSON.stringify({routeKey,id:result.sessionId,history}),{mode:0o600})
    await rename(temp,stateFile)
    console.log(savedId?'CHATDEMO_SESSION_RESUMED':'CHATDEMO_SESSION_CREATED')
  }
  if(chat){
    if(Buffer.byteLength(result.finalResponse)>524288)throw Error('OUTPUT_LIMIT')
    console.log('CHATDEMO_CHAT_RESULT '+Buffer.from(result.finalResponse,'utf8').toString('base64'))
  }
  console.log('CHATDEMO_REAL_API_PASS')
} catch {
  console.log('CHATDEMO_REAL_API_FAIL')
  process.exitCode=1
} finally {
  if(harness) try { await harness.close() } catch {}
  if(home) try { await rm(home,{recursive:true,force:true}) } catch {}
}

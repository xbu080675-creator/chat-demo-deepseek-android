// Controlled, explicitly requested real SDK text probe. The actual user key never
// enters this process: the native app relays one request with its vault credential.
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
let home, harness
try {
  const chunks=[];let size=0
  for await (const chunk of process.stdin) {
    size+=chunk.length;if(size>1048576)throw Error('INPUT_LIMIT');chunks.push(chunk)
  }
  const {port, token, model, protocol, prompt} = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const chat=prompt!==undefined
  if(chat&&(typeof prompt!=='string'||!prompt.trim()||Buffer.byteLength(prompt)>131072))throw Error('INPUT_LIMIT')
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[A-Za-z0-9_-]{43}$/.test(token) ||
      typeof model !== 'string' || !model || model.length > 256 ||
      !['openai-completions','anthropic-messages'].includes(protocol)) throw Error('INVALID_CONFIG')
  const install = resolve(process.argv[2])
  const {DeepSeekHarness} = await import(pathToFileURL(join(install,'node_modules/@deepseek-ai/dsh-sdk-client/lib/index.js')).href)
  home = await mkdtemp(join(tmpdir(),'chatdemo-real-probe-'))
  const cwd = join(home,'workspace')
  const dshHome = join(home,'dsh')
  await mkdir(cwd,{mode:0o700}); await mkdir(dshHome,{mode:0o700})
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
  const result = await harness.run(chat?'Respond to the following conversation and its final user message as text only. Do not use tools or execute commands.\n'+prompt:'Reply with a short plain text greeting only. Do not use any tools.')
  if (typeof result.finalResponse !== 'string' || !result.finalResponse.trim()) throw Error('EMPTY_RESPONSE')
  await harness.close(); harness=undefined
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

import { readFile, writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'

const DISABLED = [
  'tool-plugin-manager','tool-bash','tool-pwsh','tool-jobs','tool-fs','tool-fs-search','tool-skill',
  'tool-agent-team','tool-subagent-control','tool-subagent','tool-subagent-fork','tool-workflow',
  'tool-todo','tool-goal','tool-web','tool-document','workspace-dependencies','skill-office',
  'tool-schedule','tool-ask-user','present','tool-cordis','agent-instructions','llm-retry',
]
export async function runRestrictedText(config, install, notify = () => {}) {
  const { base, token, protocol, model, prompt } = config
  if (!/^http:\/\/127\.0\.0\.1:[0-9]+(?:\/[a-z0-9-]+(?:\/v1)?)?$/.test(base) ||
      !/^[!-~]{1,256}$/.test(token) ||
      !['openai-completions','anthropic-messages'].includes(protocol) ||
      typeof model !== 'string' || !model.trim() || model.length > 256 ||
      typeof prompt !== 'string' || !prompt.trim() || Buffer.byteLength(prompt) > 32768) throw Error('invalid-run')
  const { DeepSeekHarness } = await import(pathToFileURL(join(resolve(install),'node_modules/@deepseek-ai/dsh-sdk-client/lib/index.js')).href)
  const root = await mkdtemp(join(tmpdir(),'chatdemo-user-text-'))
  let harness
  try {
    const home=join(root,'home'), workspace=join(root,'workspace'), patch=join(root,'restricted.patch.yml')
    await mkdir(home,{mode:0o700}); await mkdir(workspace,{mode:0o700})
    const provider='chatdemo-restricted'
    await writeFile(patch,JSON.stringify([
      ...DISABLED.map(id=>({id,disabled:true})),
      {id:'session-log-deepseek',config:{enabled:false}},
      {id:'action-cards',config:{enabled:false}},
      {id:'llm-pi-ai',config:{providers:{[provider]:{
        displayName:'Android credential relay',apiKeyEnv:'CHATDEMO_EPHEMERAL_RELAY_TOKEN',api:protocol,
        baseURL:base,models:[{id:model,input:['text'],contextWindow:8192,maxTokens:2048}]
      }}}},
    ]),{mode:0o600})
    harness=new DeepSeekHarness({profile:'sdk',dshHome:home,processCwd:workspace,cwd:workspace,
      patches:[patch],provider,model,maxTokens:2048,approvalRequests:true,
      onUserQuestion:async()=>({cancelled:true}),initializeTimeoutMs:45000,requestTimeoutMs:180000,shutdownTimeoutMs:10000,
      env:{PATH:process.env.PATH,HOME:home,TMPDIR:root,LANG:'C.UTF-8',DSH_TELEMETRY_DISABLED:'1',
        DSH_PRIMARY_RUNTIME:'',DSH_PERMISSION_MODE:'read-only',CHATDEMO_EPHEMERAL_RELAY_TOKEN:token}
    })
    harness.client.start()
    harness.client.onRequest(async method=>{
      if(method==='approval/request')return {outcome:'rejected'}
      throw Error('unsupported-request')
    })
    await harness.start()
    notify('ready')
    // Prefix prevents a user message from being parsed as a native SDK slash command.
    const result=await harness.run('User text request:\n'+prompt,{onNotification:n=>{
      if(n?.method==='session.event')notify('event')
    }})
    if(typeof result.finalResponse!=='string'||!result.finalResponse.trim()||Buffer.byteLength(result.finalResponse)>256*1024)throw Error('empty-or-large-response')
    return result.finalResponse
  } finally {
    try { if(harness)await harness.close() } finally { await rm(root,{recursive:true,force:true}) }
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const chunks=[];let bytes=0
    for await(const chunk of process.stdin) { bytes+=chunk.length;if(bytes>65536)throw Error('input-limit');chunks.push(chunk) }
    const result=await runRestrictedText(JSON.parse(Buffer.concat(chunks).toString('utf8')),process.argv[2],state=>{
      if(state==='ready')console.log('CHATDEMO_SDK_READY')
    })
    console.log('CHATDEMO_RESULT '+Buffer.from(result,'utf8').toString('base64'))
  } catch { console.log('CHATDEMO_RESTRICTED_FAILED');process.exitCode=1 }
}

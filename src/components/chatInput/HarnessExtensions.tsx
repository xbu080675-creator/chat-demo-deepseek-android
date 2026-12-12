import { useRef, useState } from 'react'
import { newLibraryId,loadLibrary,saveLibrary,parseSkillName,retrieveKnowledge,mcpConfig,shellCommands,readDeviceDisplay,readDeviceBattery,openDeviceDeveloperOptions,selectedDocuments,readDocumentFile,loadMcpPresets,saveMcpPresets,discoverMcp,selectedWebUrls,validateShellCommand,validateMcpBearer,type McpDiscovery,type McpPreset,type HarnessExtensions,type LibraryEntry } from '../../services/harness/extensions.js'
import { readWorkspaceText } from '../../services/harness/workspaceInput.js'
import { LocalAdbPanel } from './LocalAdbPanel.js'
import styles from './ChatInput.module.css'
export function HarnessExtensionsPanel({zh,query,shellVerified,value,onChange}:{zh:boolean;query:string;shellVerified:boolean;value:HarnessExtensions;onChange:(v:HarnessExtensions)=>void}){
  const [entries,setEntries]=useState<LibraryEntry[]>(()=>{try{return loadLibrary()}catch{return []}})
  const [error,setError]=useState('')
  const [url,setUrl]=useState(value.mcpUrl??'')
  const [bearer,setBearer]=useState(value.mcpBearer??'')
  const [customShell,setCustomShell]=useState(value.shellCommand??'')
  const [tools,setTools]=useState(value.mcpTools?.join(', ')??'')
  const [discovery,setDiscovery]=useState<McpDiscovery|null>(null)
  const [discovering,setDiscovering]=useState(false)
  const discoveryEpoch=useRef(0)
  const changeUrl=(next:string)=>{discoveryEpoch.current++;setUrl(next);setBearer('');setDiscovery(null);setDiscovering(false);onChange({...value,mcpUrl:undefined,mcpTools:undefined,mcpBearer:undefined})}
  const inspectMcp=async()=>{const epoch=++discoveryEpoch.current;setDiscovering(true);setDiscovery(null);setError('');try{const data=await discoverMcp(url,bearer);if(epoch===discoveryEpoch.current)setDiscovery(data)}catch{if(epoch===discoveryEpoch.current)setError(zh?'MCP 连接或工具发现失败，请检查服务地址和认证要求。':'MCP discovery failed; check the endpoint and authentication requirements.')}finally{if(epoch===discoveryEpoch.current)setDiscovering(false)}}
  const toggleMcpTool=(name:string)=>{const names=[...new Set(tools.split(/[\s,]+/).filter(Boolean))];const next=names.includes(name)?names.filter(n=>n!==name):[...names,name];if(next.length>12){setError(zh?'最多授权12项工具。':'Authorize up to 12 tools.');return}setTools(next.join(', '))}
  const [busy,setBusy]=useState(false)
  const [deviceBusy,setDeviceBusy]=useState(false)
  const [presets,setPresets]=useState<McpPreset[]>(()=>{try{return loadMcpPresets()}catch{return []}})
  const [presetName,setPresetName]=useState('')
  const [webInput,setWebInput]=useState(value.webUrls?.join('\n')??'')
  const [researchKey,setResearchKey]=useState(value.researchKey??'')
  const documentIds=(value.documents??[]).map(d=>d.alias.slice(4,-4))
  const toggleDocument=(id:string)=>{try{const ids=documentIds.includes(id)?documentIds.filter(x=>x!==id):[...documentIds,id];onChange({...value,documents:ids.length?selectedDocuments(entries,ids):undefined});setError('')}catch{setError(zh?'最多选8个文档，总计256 KiB。':'Select up to 8 documents, 256 KiB total.')}}
  const savePreset=()=>{try{const cfg=mcpConfig(url,tools);const next=[...presets.filter(x=>x.name!==presetName.trim()),{name:presetName.trim(),url:cfg.mcpUrl!,tools:cfg.mcpTools!}];saveMcpPresets(next);setPresets(next);setError('')}catch{setError(zh?'服务配置无效或已达保存上限。':'Invalid preset or limit reached.')}}
  const update=(next:LibraryEntry[])=>{saveLibrary(next);setEntries(next)}
  const add=async(file:File,kind:LibraryEntry['kind'])=>{
    if(busy)return;setBusy(true);setError('')
    try{const data=await (kind==='document'?readDocumentFile(file):readWorkspaceText(file)),entry:LibraryEntry={...data,id:newLibraryId(),kind,...(kind==='skill'?{skillName:parseSkillName(data.text)}:{})};update([...entries,entry])}
    catch{setError(kind==='document'?(zh?'文档导入失败：检查 UTF-8、64 KiB 上限及24项库容量。':'Document import failed: check UTF-8, 64 KiB limit and 24-item library.'): (zh?'导入失败：检查 UTF-8、8 KiB 上限、24 项库容量及 Skill frontmatter。':'Import failed: check UTF-8, 8 KiB limit, 24-item library and skill frontmatter.'))}
    finally{setBusy(false)}
  }
  const remove=(entry:LibraryEntry)=>{try{update(entries.filter(e=>e.id!==entry.id));onChange({...value,skillName:undefined,skillText:undefined,knowledgeText:undefined,outputSeed:value.outputSeed===entry.text?undefined:value.outputSeed,documents:value.documents?.filter(d=>d.alias!=='doc-'+entry.id+'.txt').length?value.documents.filter(d=>d.alias!=='doc-'+entry.id+'.txt'):undefined})}catch{setError(zh?'删除失败':'Delete failed')}}
  const search=()=>{const text=retrieveKnowledge(entries,query);onChange({...value,knowledgeText:text||undefined});setError(text?'':zh?'当前输入未匹配知识库，请先输入任务关键词。':'No matches for the current prompt; enter task keywords first.')}
  return <section className={styles.extensionPanel}>
    <details><summary>{zh?'工具预算':'Tool budget'}</summary>
      <small>{zh?'本轮最多执行所选次数的工具调用，模型请求上限多一次。每次仍需批准。':'Selected maximum tool calls, plus one final model request. Every action still requires approval.'}</small>
      <select aria-label={zh?'工具调用上限':'Tool call limit'} value={value.maxCalls??4} onChange={e=>onChange({...value,maxCalls:e.currentTarget.value==='8'?8:4})}><option value="4">4</option><option value="8">8</option></select>
    </details>
    <details><summary>{zh?'多文件工作区':'Multi-file workspace'}</summary>
      <small>{zh?'保存 UTF-8 文档副本；当前会话保留选中的最多8个文件（每个64 KiB、总计256 KiB）。Agent 可在所选目录 glob/grep 和分页读取，不修改原件。':'Store UTF-8 copies; select up to 8 files per task (64 KiB each, 256 KiB total). Agent can glob, grep and page through selected files; originals are unchanged.'}</small>
      <label>{zh?'导入文档':'Import document'}<input type="file" disabled={busy} accept=".txt,.md,.csv,.json,.log,.py,.js,.ts,.yaml,.yml,text/*" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void add(f,'document')}}/></label>
      {entries.filter(e=>e.kind==='document').map(e=><div className={styles.extensionRow} key={e.id}><input type="checkbox" aria-label={e.name} checked={documentIds.includes(e.id)} onChange={()=>toggleDocument(e.id)}/><span title={e.name}>{e.name}</span><button type="button" onClick={()=>remove(e)}>{zh?'删除':'Delete'}</button></div>)}
      <small>{zh?'已选':'Selected'} {documentIds.length}/8</small>
      <small>{zh?'从文档库选择文本作为本轮可编辑产物（需要开启生成与修改）。原始文档保留。':'Choose a library document as the editable output copy (enable output editing first). Original remains unchanged.'}</small>
      <select aria-label={zh?'继续编辑文档副本':'Continue editing a copy'} value={value.outputSeed===undefined?'':entries.find(e=>e.kind==='document'&&e.text===value.outputSeed)?.id??''} onChange={e=>{const entry=entries.find(x=>x.id===e.currentTarget.value&&x.kind==='document');onChange({...value,outputSeed:entry?.text})}}><option value="">{zh?'不选用':'None'}</option>{entries.filter(e=>e.kind==='document'&&new TextEncoder().encode(e.text).length<=16384).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select>
    </details>
    <details><summary>{zh?'Skills · 本地技能':'Skills · Local library'}</summary>
      <small>{zh?'导入标准 SKILL.md，明确选用后交给上游 Skills 加载器。文件仅存本机应用数据。':'Import SKILL.md and select a skill for the upstream loader. Stored in local app data.'}</small>
      <label>{zh?'导入技能':'Import skill'}<input type="file" disabled={busy} accept=".md,text/markdown,text/plain" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void add(f,'skill')}}/></label>
      {entries.filter(e=>e.kind==='skill').map(e=><div className={styles.extensionRow} key={e.id}><span>{e.skillName}</span><button type="button" onClick={()=>onChange({...value,skillName:e.skillName,skillText:e.text})}>{zh?'本轮使用':'Use this turn'}</button><button type="button" onClick={()=>remove(e)}>{zh?'删除':'Delete'}</button></div>)}
      {value.skillName?<div className={styles.extensionRow}><span>{value.skillName}</span><button type="button" onClick={()=>onChange({...value,skillName:undefined,skillText:undefined})}>{zh?'取消选用':'Deselect'}</button></div>:null}
    </details>
    <details><summary>{zh?'知识库 · 文本检索':'Knowledge · Text retrieval'}</summary>
      <small>{zh?'本地关键词检索，按来源与行号生成片段；选中后仍需批准读取才会发送给模型。非向量数据库。':'Local keyword retrieval with source and line labels; explicit read approval before sending to the model. Not a vector database.'}</small>
      <label>{zh?'导入知识文件':'Import document'}<input type="file" disabled={busy} accept=".txt,.md,.csv,.json,text/*" onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void add(f,'knowledge')}}/></label>
      {entries.filter(e=>e.kind==='knowledge').map(e=><div className={styles.extensionRow} key={e.id}><span>{e.name}</span><button type="button" onClick={()=>remove(e)}>{zh?'删除':'Delete'}</button></div>)}
      <button type="button" onClick={search}>{zh?'按当前输入检索并选用':'Retrieve for current prompt'}</button>
      {value.knowledgeText?<><pre className={styles.toolPreview}>{value.knowledgeText}</pre><button type="button" onClick={()=>onChange({...value,knowledgeText:undefined})}>{zh?'取消选用':'Deselect'}</button></>:null}
    </details>
    <details><summary>{zh?'MCP · HTTPS 服务':'MCP · HTTPS server'}</summary>
      <small>{zh?'上游 MCP Manager 连接用户指定的 HTTPS 服务；可先测试连接并勾选实际发现的工具，也可手工填写原名。每次调用展示参数并单独审批。支持临时 Bearer 认证（原生中继，不保存），暂不支持 OAuth、stdio 或自动安装。':'Upstream MCP Manager connects to your HTTPS server. Discover and select actual tools or specify their raw names. Each call requires approval. Per-turn Bearer authentication via the native relay; no OAuth, stdio or automatic installation yet.'}</small>
      <input aria-label="MCP URL" placeholder="https://example.com/mcp" value={url} onChange={e=>changeUrl(e.currentTarget.value)}/>
      <input type="password" autoComplete="off" aria-label="MCP Bearer token" placeholder={zh?'Bearer Token（可选，不保存）':'Bearer token (optional, not saved)'} value={bearer} onChange={e=>{setBearer(e.currentTarget.value);discoveryEpoch.current++;setDiscovery(null);setDiscovering(false);onChange({...value,mcpUrl:undefined,mcpTools:undefined,mcpBearer:undefined})}}/>
      <button type="button" disabled={discovering} onClick={()=>void inspectMcp()}>{discovering?(zh?'正在连接并发现工具':'Discovering tools'):(zh?'测试连接 / 发现工具':'Test connection / discover tools')}</button>
      {discovery?<><small>{discovery.server} · {discovery.protocol} · {discovery.tools.length} {zh?'项可选工具':'available tools'}</small>{discovery.tools.map(tool=><label className={styles.extensionRow} key={tool.name}><input type="checkbox" checked={tools.split(/[\s,]+/).includes(tool.name)} onChange={()=>toggleMcpTool(tool.name)}/><span title={tool.description}>{tool.name} · {tool.description}</span></label>)}</>:null}
      <input aria-label={zh?'允许的 MCP 工具':'Allowed MCP tools'} placeholder="search, lookup" value={tools} onChange={e=>setTools(e.currentTarget.value)}/>
      <input aria-label={zh?"服务配置名称":"Preset name"} placeholder={zh?"配置名称":"Preset name"} value={presetName} onChange={e=>setPresetName(e.currentTarget.value)}/>
      <button type="button" onClick={savePreset}>{zh?"保存配置":"Save preset"}</button>
      {presets.map(p=><div className={styles.extensionRow} key={p.name}><span>{p.name}</span><button type="button" onClick={()=>{changeUrl(p.url);setTools(p.tools.join(", "));setPresetName(p.name)}}>{zh?"载入":"Load"}</button><button type="button" onClick={()=>{try{const next=presets.filter(x=>x.name!==p.name);saveMcpPresets(next);setPresets(next)}catch{setError(zh?"删除失败":"Delete failed")}}}>{zh?"删除":"Delete"}</button></div>)}
      <button type="button" onClick={()=>{try{onChange({...value,...mcpConfig(url,tools),mcpBearer:bearer?validateMcpBearer(bearer):undefined});setError('')}catch{setError(zh?'MCP 地址或工具名称无效':'Invalid MCP URL or tool names')}}}>{zh?'本轮连接':'Connect this turn'}</button>
      {value.mcpUrl?<div className={styles.extensionRow}><span>{value.mcpUrl}</span><button type="button" onClick={()=>onChange({...value,mcpUrl:undefined,mcpTools:undefined,mcpBearer:undefined})}>{zh?'取消连接':'Deselect'}</button></div>:null}
    </details>
    <details><summary>{zh?'本地 MCP · stdio':'Local MCP · stdio'}</summary>
      <label><input type="checkbox" checked={value.localMcp===true} onChange={e=>onChange({...value,localMcp:e.currentTarget.checked||undefined})}/>{zh?'启用内置数据工具':'Enable built-in data tools'}</label>
      <small>{zh?'使用真实 MCP stdio 连接内置 Node 服务，提供文本统计、JSON 格式化、数字统计，逐次审批。只处理传入数据，不访问文件、不联网、不执行任意脚本。暂不支持导入或安装第三方 stdio 服务。':'Real MCP stdio transport to a bundled Node service: text metrics, JSON formatting and number statistics. Every call requires approval; arguments only, no file, network or arbitrary code access. Third-party stdio imports/installations are not supported yet.'}</small>
    </details>
    <details><summary>{zh?'联网研究 · 多轮搜索':'Web research · Iterative search'}</summary>
      <small>{zh?'使用独立的 DeepSeek 官方 API Key，仅发送每次明确批准的搜索词。最多3轮查询，每轮最多2次服务端搜索。额外模型费用由该 Key 承担，不计入聊天 Token。密钥不保存；请勿输入第三方中转密钥。':'Use a separate official DeepSeek API key. Only individually approved search queries are sent. Up to 3 queries with 2 server searches each. Additional provider charges are separate from chat token totals. The key is not saved; do not enter a third-party gateway key.'}</small>
      <input type="password" autoComplete="off" aria-label="DeepSeek search API key" placeholder={zh?'官方 DeepSeek API Key':'Official DeepSeek API key'} value={researchKey} onChange={e=>{setResearchKey(e.currentTarget.value);onChange({...value,researchKey:undefined})}}/>
      <button type="button" onClick={()=>{try{const key=validateMcpBearer(researchKey);onChange({...value,researchKey:key});setError('')}catch{setError(zh?'搜索密钥格式无效':'Invalid search key')}}}>{zh?'启用本轮研究':'Enable research for this turn'}</button>
      {value.researchKey?<><small>{zh?'已启用；每次查询仍需审批。':'Enabled; each query still requires approval.'}</small><button type="button" onClick={()=>{setResearchKey('');onChange({...value,researchKey:undefined})}}>{zh?'取消研究':'Disable research'}</button></>:null}
    </details>
    <details><summary>{zh?'网页读取 · 指定来源':'Web fetch · Selected sources'}</summary>
      <small>{zh?'每行一个你明确选择的 HTTPS 页面，最多6个。不自动搜索或跟随跳转；每次读取需审批，结果发送当前模型。请勿填写带私密查询参数的链接。':'Enter up to six exact HTTPS pages, one per line. No automatic search or redirects; every fetch requires approval and sends results to the model. Avoid private query parameters.'}</small>
      <textarea aria-label={zh?'网页地址':'Page URLs'} rows={3} value={webInput} onChange={e=>setWebInput(e.currentTarget.value)} />
      <button type="button" onClick={()=>{try{onChange({...value,webUrls:selectedWebUrls(webInput)});setError('')}catch{setError(zh?'网页地址无效':'Invalid page URLs')}}}>{zh?'本轮选用':'Use this turn'}</button>
      {value.webUrls?<><small>{value.webUrls.length} {zh?'个已选来源':'selected sources'}</small><button type="button" onClick={()=>onChange({...value,webUrls:undefined})}>{zh?'取消选用':'Deselect'}</button></>:null}
    </details>
    <details><summary>Shell / Python / Node.js</summary>
      {!shellVerified?<small role="status">{zh?"当前设备尚未通过 Shell 离线预检，请在 Harness 设置中重新检查；其他工具不受影响。":"Shell device preflight has not passed. Rerun the check in Harness settings; other tools are unaffected."}</small>:null}
      <fieldset disabled={!shellVerified}>
      <small>{zh?'可选预设或用户亲自填写的单条命令；需再次审批。自定义命令只允许只读工作区，上游沙箱不保证隔绝读取及联网，不运行不可信代码。':'Use a preset or an exact user-entered command, with approval. Custom commands require a read-only workspace. Read and network isolation are not guaranteed. Do not run untrusted code.'}</small>
      <select aria-label="Shell command" value={value.shellCommand??''} onChange={e=>onChange({...value,shellCommand:e.currentTarget.value||undefined})}><option value="">{zh?'不启用':'Disabled'}</option>{shellCommands.map(c=><option key={c} value={c}>{c}</option>)}</select>
      <textarea rows={3} aria-label={zh?'自定义 Bash 命令':'Custom Bash command'} value={customShell} onChange={e=>setCustomShell(e.currentTarget.value)} />
      <button type="button" onClick={()=>{try{const command=validateShellCommand(customShell);if(!window.confirm(zh?'只允许这条明确输入的命令，命令会提供给模型；上游沙箱不隔绝读取及联网。确认？':'Approve only this exact command; the model sees it, and the sandbox does not isolate reads or networking. Continue?'))return;onChange({...value,shellCommand:command});setError('')}catch{setError(zh?'命令无效':'Invalid command')}}}>{zh?'选用自定义命令':'Use exact command'}</button>
      {value.shellCommand?<><pre className={styles.toolPreview}>{value.shellCommand}</pre><button type="button" onClick={()=>onChange({...value,shellCommand:undefined})}>{zh?'取消命令':'Deselect command'}</button></>:null}
      </fieldset>
    </details>
    <details><summary>{zh?'设备诊断 · 电量 / Shizuku / ADB':'Device diagnostics · Battery / Shizuku / ADB'}</summary>
      <small>{zh?'电量通过 Android 系统公开接口读取，不需要 Shell 或 Shizuku；选用后仍需单次批准 Agent 读取快照。':'Battery uses public Android APIs, no Shell or Shizuku. Agent access to the selected snapshot still requires approval.'}</small>
      <button type="button" disabled={deviceBusy} onClick={async()=>{if(!window.confirm(zh?'读取当前电池状态并选入本轮工作区？':'Read battery status and select it for this turn?'))return;setDeviceBusy(true);setError('');try{const text=await readDeviceBattery();onChange({...value,deviceText:text})}catch{setError(zh?'无法获取真实电池状态。':'Actual battery status unavailable.')}finally{setDeviceBusy(false)}}}>{deviceBusy?(zh?'查询中':'Querying'):(zh?'读取电量与电池状态':'Read battery status')}</button>
      <small>{zh?'Shizuku 已授权后可真实读取屏幕尺寸与密度。仅查询，不修改设置；数据选用后仍需 Agent 读取审批。ADB 独立本机配对入口见下方。':'After Shizuku authorization, read actual display size and density. No settings changes. Agent read approval is still required. The local ADB pairing panel is below.'}</small>
      <button type="button" disabled={deviceBusy} onClick={async()=>{if(!window.confirm(zh?'允许通过 Shizuku 查询当前屏幕尺寸与密度？':'Allow Shizuku to query current display size and density?'))return;setDeviceBusy(true);setError('');try{const text=await readDeviceDisplay();onChange({...value,deviceText:text})}catch{setError(zh?'设备查询失败：请检查 Shizuku 服务和授权。':'Device query failed; check Shizuku service and permission.')}finally{setDeviceBusy(false)}}}>{deviceBusy?(zh?'查询中':'Querying'):(zh?'读取设备显示信息':'Read display information')}</button>
      {value.deviceText?<><pre className={styles.toolPreview}>{value.deviceText}</pre><button type="button" onClick={()=>onChange({...value,deviceText:undefined})}>{zh?'取消选用':'Deselect'}</button></>:null}
      <button type="button" onClick={()=>void openDeviceDeveloperOptions().catch(()=>setError(zh?'无法打开系统设置':'Cannot open system settings'))}>{zh?'打开 Android 开发者选项':'Open Android developer options'}</button>
    </details>
    <LocalAdbPanel zh={zh} onRead={text=>onChange({...value,deviceText:text})}/>
    {error?<small role="alert">{error}</small>:null}
  </section>
}

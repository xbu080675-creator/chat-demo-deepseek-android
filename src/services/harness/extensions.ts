/** User-selected extension capabilities are snapshotted per turn, never granted by a model. */
export type WorkspaceDocument={alias:string;title:string;text:string}
export type HarnessExtensions={outputSeed?:string;webUrls?:string[];maxCalls?:4|8;documents?:WorkspaceDocument[];skillName?:string;skillText?:string;knowledgeText?:string;deviceText?:string;shellCommand?:string;mcpUrl?:string;mcpTools?:string[];mcpBearer?:string;researchKey?:string;localMcp?:boolean}
export type LibraryEntry={id:string;name:string;text:string;kind:'knowledge'|'skill'|'document';skillName?:string}
export const shellCommands=['pwd','node --version','python3 --version',`python3 -c 'print("Hello, World!")'`,`node -e 'console.log("Hello, World!")'`] as const
const KEY='chatdemo.harness.library.v1'
const bytes=(v:string)=>new TextEncoder().encode(v).length
export function newLibraryId():string{
  // Android WebView may lack randomUUID on an older or non-secure origin.
  // getRandomValues remains cryptographically random; no Math.random fallback.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
}
export function parseSkillName(text:string):string{
  const front=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1]
  const name=front?.match(/^name:\s*([a-z][a-z0-9-]{0,47})\s*$/m)?.[1]
  if(!name||!front?.match(/^description:\s*\S/m))throw Error('SKILL_INVALID')
  return name
}
export function validateLibrary(value:unknown):LibraryEntry[]{
  if(!Array.isArray(value)||value.length>24)throw Error('LIBRARY_LIMIT')
  const ids=new Set<string>()
  return value.map(v=>{
    if(!v||typeof v.id!=='string'||! /^[A-Za-z0-9_-]{1,100}$/.test(v.id)||ids.has(v.id)||typeof v.name!=='string'||v.name.length>160||typeof v.text!=='string'||!v.text.trim()||v.text.includes('\u0000')||bytes(v.text)>(v.kind==='document'?65536:8192)||!['skill','knowledge','document'].includes(v.kind))throw Error('LIBRARY_INVALID')
    ids.add(v.id)
    return {id:v.id,name:v.name,text:v.text,kind:v.kind,...(v.kind==='skill'?{skillName:parseSkillName(v.text)}:{})}
  })
}
export function loadLibrary():LibraryEntry[]{
  const raw=localStorage.getItem(KEY);return raw?validateLibrary(JSON.parse(raw)):[]
}
export function saveLibrary(entries:LibraryEntry[]):void{localStorage.setItem(KEY,JSON.stringify(validateLibrary(entries)))}
function tokens(s:string):string[]{
  const words=s.toLowerCase().match(/[a-z0-9_]{2,}|[\p{Script=Han}]+/gu)??[]
  return [...new Set(words.flatMap(w=>/^[\p{Script=Han}]+$/u.test(w)?Array.from(w).flatMap((c,i,a)=>i<a.length-1?[c,c+a[i+1]]:[c]):[w]))].slice(0,100)
}
export function retrieveKnowledge(entries:LibraryEntry[],query:string):string{
  const terms=tokens(query)
  if(!terms.length)return ''
  const chunks=entries.filter(e=>e.kind==='knowledge').flatMap(e=>{
    const lines=e.text.split(/\r?\n/);const parts:{text:string;line:number}[]=[]
    for(let i=0;i<lines.length;i++){const line=lines[i];for(let j=0;j<Math.max(1,line.length);j+=500)parts.push({text:line.slice(j,j+500),line:i+1})}
    const result:{text:string;score:number}[]=[]
    for(let i=0;i<parts.length;i+=3){
      const p=parts.slice(i,i+3),text=p.map(x=>x.text).join('\n'),hay=(e.name+' '+text).toLowerCase()
      const score=terms.reduce((n,t)=>n+(hay.includes(t)?t.length:0),0)
      if(score)result.push({text:'[Source: '+e.name.replace(/[\r\n]/g,' ')+' | lines '+p[0].line+'–'+p[p.length-1].line+']\n'+text,score})
    }
    return result
  }).sort((a,b)=>b.score-a.score)
  let result=''
  for(const chunk of chunks.slice(0,8)){const next=result+(result?'\n\n':'')+chunk.text;if(bytes(next)<=8192)result=next}
  return result
}
export function mcpConfig(url:string,tools:string):Pick<HarnessExtensions,'mcpUrl'|'mcpTools'>{
  const u=new URL(url.trim()),names=[...new Set(tools.split(/[\s,]+/).filter(Boolean))]
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.href.length>1024||!names.length||names.length>12||names.some(n=>!/^[A-Za-z0-9_-]{1,40}$/.test(n)))throw Error('MCP_CONFIG_INVALID')
  return {mcpUrl:u.href,mcpTools:names}
}

type DeviceBridge={readBattery?:(options:{confirmed:boolean})=>Promise<unknown>;readDisplay?:(options:{confirmed:boolean})=>Promise<unknown>;openDeveloperOptions?:()=>Promise<void>}
function deviceBridge():DeviceBridge|undefined{return (window as Window & {Capacitor?:{Plugins?:{ChatDemoDevice?:DeviceBridge}}}).Capacitor?.Plugins?.ChatDemoDevice}
export async function readDeviceBattery():Promise<string>{
  const bridge=deviceBridge();if(!bridge?.readBattery)throw Error('BATTERY_UNAVAILABLE')
  const value=await bridge.readBattery({confirmed:true})
  if(!value||typeof value!=='object')throw Error('BATTERY_INVALID')
  const v=value as Record<string,unknown>
  if(v.backend!=='android-battery'||typeof v.percent!=='number'||!Number.isInteger(v.percent)||v.percent<0||v.percent>100||
    typeof v.status!=='string'||!['charging','discharging','not-charging','full','unknown'].includes(v.status)||
    typeof v.health!=='string'||!['good','overheat','cold','dead','over-voltage','failure','unknown'].includes(v.health))throw Error('BATTERY_INVALID')
  const temp=v.temperatureC
  return 'Backend: Android BatteryManager\nBattery: '+v.percent+'%\nStatus: '+v.status+'\nHealth: '+v.health+
    (typeof temp==='number'&&Number.isFinite(temp)&&temp>=-50&&temp<=150?'\nTemperature: '+temp.toFixed(1)+' C':'\nTemperature: unavailable')
}
export async function readDeviceDisplay():Promise<string>{
  const bridge=deviceBridge();if(!bridge?.readDisplay)throw Error('DEVICE_UNAVAILABLE')
  const value=await bridge.readDisplay({confirmed:true})
  if(!value||typeof value!=='object')throw Error('DEVICE_INVALID')
  const v=value as Record<string,unknown>
  if(v.backend!=='shizuku'||(v.serviceUid!==0&&v.serviceUid!==2000)||typeof v.displaySize!=='string'||typeof v.displayDensity!=='string'||v.displaySize.length>2048||v.displayDensity.length>2048)throw Error('DEVICE_INVALID')
  return 'Backend: Shizuku\nService UID: '+v.serviceUid+'\n'+v.displaySize+'\n'+v.displayDensity
}
export async function openDeviceDeveloperOptions():Promise<void>{const bridge=deviceBridge();if(!bridge?.openDeveloperOptions)throw Error('DEVICE_UNAVAILABLE');await bridge.openDeveloperOptions()}

export function selectedDocuments(entries:LibraryEntry[],ids:string[]):WorkspaceDocument[]{
  if(ids.length>8||new Set(ids).size!==ids.length)throw Error('DOCUMENT_LIMIT')
  let total=0
  return ids.map(id=>{
    const e=entries.find(x=>x.id===id&&x.kind==='document')
    if(!e||(total+=bytes(e.text))>262144)throw Error('DOCUMENT_LIMIT')
    return {alias:'doc-'+e.id+'.txt',title:e.name.replace(/[\r\n\u0000]/g,' '),text:e.text}
  })
}
export async function readDocumentFile(file:Pick<File,'name'|'size'|'arrayBuffer'>):Promise<{name:string;text:string}>{
  if(file.size<1||file.size>65536)throw Error('DOCUMENT_LIMIT')
  const data=await file.arrayBuffer()
  if(data.byteLength!==file.size||data.byteLength>65536)throw Error('DOCUMENT_LIMIT')
  const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
  if(!text.trim()||text.includes('\u0000'))throw Error('DOCUMENT_INVALID')
  return {name:file.name.slice(0,160),text}
}
export type McpPreset={name:string;url:string;tools:string[]}
const MCP_KEY='chatdemo.harness.mcp-presets.v1'
export function loadMcpPresets():McpPreset[]{
  const raw=localStorage.getItem(MCP_KEY);if(!raw)return []
  const data:unknown=JSON.parse(raw);if(!Array.isArray(data)||data.length>12)throw Error('MCP_PRESET_INVALID')
  return data.map(v=>{if(!v||typeof v.name!=='string'||!v.name.trim()||v.name.length>80||typeof v.url!=='string'||!Array.isArray(v.tools)||v.tools.some((t:unknown)=>typeof t!=='string'))throw Error('MCP_PRESET_INVALID');const cfg=mcpConfig(v.url,v.tools.join(','));return {name:v.name,url:cfg.mcpUrl!,tools:cfg.mcpTools!}})
}
export function saveMcpPresets(presets:McpPreset[]):void{
  if(presets.length>12)throw Error('MCP_PRESET_LIMIT')
  const safe=presets.map(v=>{if(!v.name.trim()||v.name.length>80)throw Error('MCP_PRESET_INVALID');const cfg=mcpConfig(v.url,v.tools.join(','));return {name:v.name.trim(),url:cfg.mcpUrl!,tools:cfg.mcpTools!}})
  localStorage.setItem(MCP_KEY,JSON.stringify(safe))
}

export type McpDiscoveredTool={name:string;description:string}
export type McpDiscovery={server:string;protocol:string;tools:McpDiscoveredTool[]}
export function validateMcpDiscovery(data:unknown):McpDiscovery{
  if(!data||typeof data!=='object')throw Error('MCP_DISCOVERY_INVALID')
  const v=data as Record<string,unknown>
  if(typeof v.server!=='string'||v.server.length>120||typeof v.protocol!=='string'||!Array.isArray(v.tools)||v.tools.length>128)throw Error('MCP_DISCOVERY_INVALID')
  const seen=new Set<string>()
  const tools=v.tools.map(t=>{if(!t||typeof t.name!=='string'||! /^[A-Za-z0-9_-]{1,40}$/.test(t.name)||seen.has(t.name)||typeof t.description!=='string'||t.description.length>400)throw Error('MCP_DISCOVERY_INVALID');seen.add(t.name);return {name:t.name,description:t.description}})
  return {server:v.server,protocol:v.protocol,tools}
}
export function validateMcpBearer(value:string):string{if(value.length<8||value.length>4096||! /^[A-Za-z0-9._~+/=-]+$/.test(value))throw Error('MCP_BEARER_INVALID');return value}
export async function discoverMcp(url:string,bearer=''):Promise<McpDiscovery>{
  const cfg=mcpConfig(url,'placeholder')
  const native=(window as Window & {Capacitor?:{Plugins?:{ChatDemoHarness?:{discoverMcp?:(options:{url:string;bearer?:string})=>Promise<unknown>}}}}).Capacitor?.Plugins?.ChatDemoHarness
  if(!native?.discoverMcp)throw Error('MCP_DISCOVERY_UNAVAILABLE')
  return validateMcpDiscovery(await native.discoverMcp({url:cfg.mcpUrl!,...(bearer?{bearer:validateMcpBearer(bearer)}:{})}))
}

export type LocalAdbStatus='disconnected'|'paired'|'connected'
type LocalAdbBridge={status?:()=>Promise<unknown>;pair?:(options:{port:number;code:string;confirmed:boolean})=>Promise<unknown>;connect?:(options:{port:number;confirmed:boolean})=>Promise<unknown>;readDisplay?:(options:{confirmed:boolean})=>Promise<unknown>;disconnect?:(options:{confirmed:boolean})=>Promise<unknown>}
function adbBridge():LocalAdbBridge{
  const value=(window as Window & {Capacitor?:{Plugins?:{ChatDemoAdb?:LocalAdbBridge}}}).Capacitor?.Plugins?.ChatDemoAdb
  if(!value)throw Error('ADB_UNAVAILABLE');return value
}
export function adbPort(text:string):number{
  if(!/^[0-9]{4,5}$/.test(text))throw Error('ADB_PORT_INVALID')
  const value=Number(text);if(value<1024||value>65535)throw Error('ADB_PORT_INVALID');return value
}
function adbState(value:unknown):LocalAdbStatus{
  const state=(value as {status?:unknown}|null)?.status
  if(state!=='disconnected'&&state!=='paired'&&state!=='connected')throw Error('ADB_STATUS_INVALID')
  return state
}
export async function getLocalAdbStatus():Promise<LocalAdbStatus>{const native=adbBridge();if(!native.status)throw Error('ADB_UNAVAILABLE');return adbState(await native.status())}
export async function pairLocalAdb(port:string,code:string):Promise<LocalAdbStatus>{
  if(!/^[0-9]{6}$/.test(code))throw Error('ADB_PAIR_INVALID')
  const native=adbBridge();if(!native.pair)throw Error('ADB_UNAVAILABLE')
  return adbState(await native.pair({port:adbPort(port),code,confirmed:true}))
}
export async function connectLocalAdb(port:string):Promise<LocalAdbStatus>{const native=adbBridge();if(!native.connect)throw Error('ADB_UNAVAILABLE');return adbState(await native.connect({port:adbPort(port),confirmed:true}))}
export async function disconnectLocalAdb():Promise<LocalAdbStatus>{const native=adbBridge();if(!native.disconnect)throw Error('ADB_UNAVAILABLE');return adbState(await native.disconnect({confirmed:true}))}
export async function readLocalAdbDisplay():Promise<string>{
  const native=adbBridge();if(!native.readDisplay)throw Error('ADB_UNAVAILABLE')
  const value=await native.readDisplay({confirmed:true});if(adbState(value)!=='connected')throw Error('ADB_NOT_CONNECTED')
  const v=value as Record<string,unknown>
  if(v.backend!=='adb'||typeof v.displaySize!=='string'||typeof v.displayDensity!=='string'||v.displaySize.length>2048||v.displayDensity.length>2048)throw Error('ADB_RESULT_INVALID')
  return 'Backend: Local ADB\n'+v.displaySize+'\n'+v.displayDensity
}

/** Save an explicit copy of a finished output to the local document library. */
export function saveOutputToLibrary(name:string,text:string):LibraryEntry{
  const entry:LibraryEntry={id:newLibraryId(),name:name.slice(0,160),text,kind:'document'}
  saveLibrary([...loadLibrary(),entry]);return entry
}
export function selectedWebUrls(text:string):string[]{
  const urls=[...new Set(text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map(value=>{
    const u=new URL(value)
    if(u.protocol!=='https:'||u.username||u.password||u.hash||u.port||!/^([a-z0-9-]+\.)+[a-z]{2,63}$/i.test(u.hostname)||/\.(local|internal)$/i.test(u.hostname)||u.href.length>2048)throw Error('WEB_URL_INVALID')
    return u.href
  }))]
  if(!urls.length||urls.length>6)throw Error('WEB_URL_LIMIT')
  return urls
}

export function validateShellCommand(value:string):string{if(!value.trim()||value.includes('\u0000')||new TextEncoder().encode(value).length>4096)throw Error('SHELL_COMMAND_NOT_ALLOWED');return value}

import {useEffect,useRef,useState} from 'react'
import {useOverlayBack,useSwipeDismiss} from '../../app/overlays.js'
import {useSettings,setThinking,setSearch,setProvider,reasoningModeFor,searchModeFor,usesSystemKeyVault} from '../../services/settings.js'
import {useChatStore} from '../../services/chat/store.js'
import {getVisibleMessages} from '../../services/chat/branches.js'
import {readHarnessPlatform,type HarnessPlatformInfo} from '../../services/harness/platform.js'
import {readHarnessTasks,type HarnessTask} from '../../services/harness/tasks.js'
import {useWorkspaceSessions,EMPTY_WORKSPACE} from '../../services/harness/workspaceSession.js'
import {openSettings} from '../settings/settingsDialogState.js'
import {closeSessionControls,openCurrentWorkspace,useSessionControls} from './sessionControlsState.js'
import styles from './SessionControls.module.css'
export function SessionControls(){
 const open=useSessionControls(s=>s.open),[mounted,setMounted]=useState(open)
 const panel=useRef<HTMLDivElement>(null),mask=useRef<HTMLDivElement>(null)
 const zh=useSettings(s=>s.locale==='zh-CN'),engine=useSettings(s=>s.chatEngine),provider=useSettings(s=>s.provider),thinking=useSettings(s=>s.thinking),search=useSettings(s=>s.search)
 const enabled=useSettings(s=>s.harnessWorkspaceEnabled)
 const modelIds=useSettings(s=>s.modelIds)
 const [modelOpen,setModelOpen]=useState(false),[modelBusy,setModelBusy]=useState(false),[modelError,setModelError]=useState(''),[modelQuery,setModelQuery]=useState('')
 const modelLock=useRef(false)
 useEffect(()=>{if(!open){setModelOpen(false);setModelQuery('');setModelError('')}},[open])
 const activeId=useChatStore(s=>s.activeId),session=useChatStore(s=>s.activeId?s.sessionCache[s.activeId]:undefined)
 const streaming=useChatStore(s=>Object.keys(s.streaming).length>0||s.importingHistory)
 const selected=useWorkspaceSessions(s=>s.sessions.get(activeId)??EMPTY_WORKSPACE)
 const [runtime,setRuntime]=useState<HarnessPlatformInfo|null>(null),[tasks,setTasks]=useState<HarnessTask[]>([])
 const [unavailable,setUnavailable]=useState(false)
 const android=usesSystemKeyVault()
 useEffect(()=>{if(open){setMounted(true);return}const timer=window.setTimeout(()=>setMounted(false),240);return()=>clearTimeout(timer)},[open])
 useEffect(()=>{if(panel.current)panel.current.inert=!open},[open,mounted])
 useOverlayBack(open,closeSessionControls,31)
 useSwipeDismiss(panel,open&&mounted,'right',closeSessionControls,mask)
 useEffect(()=>{
   setRuntime(null);setTasks([]);setUnavailable(false)
   if(!open||!android)return
   let live=true,timer:ReturnType<typeof setTimeout>
   const poll=async()=>{
     try{const value=await readHarnessPlatform();if(live)setRuntime(value)}catch{if(live)setRuntime(null)}
     if(activeId&&engine==='harness')try{const value=await readHarnessTasks(activeId);if(live){setTasks(value);setUnavailable(false)}}catch{if(live){setTasks([]);setUnavailable(true)}}
     if(live)timer=setTimeout(poll,1500)
   };void poll();return()=>{live=false;clearTimeout(timer)}
 },[open,android,activeId,engine])
 if(!open&&!mounted)return null
 const messages=session?getVisibleMessages(session):[]
 const reply=messages.findLast(m=>m.role==='assistant')
 const counts=reply?.role==='assistant'?reply.usage?.reportedTokens:undefined
 const last=tasks.at(-1)
 const toolSteps=last?.events.filter(e=>e.kind==='tool-result-received').length
 const canWorkspace=android&&engine==='harness'&&provider.mode==='openai'&&provider.deliveryMode!=='buffered'&&!thinking&&!search&&!streaming
 const canThink=engine==='direct'&&provider.mode==='deepseek'||reasoningModeFor(provider)!=='none'
 const canSearch=engine==='harness'?searchModeFor(provider)==='openai-web':provider.mode==='deepseek'||searchModeFor(provider)!=='none'
 const fmt=(n:number|undefined)=>typeof n==='number'?n.toLocaleString():'—'
 const cached=counts?.cached,input=counts?.input
 const cacheRate=typeof cached==='number'&&typeof input==='number'&&input>0&&cached<=input?Math.round(cached/input*100)+'%':'—'
 const go=(route:Parameters<typeof openSettings>[0])=>{closeSessionControls();openSettings(route)}
 const chooseModel=async(model:string)=>{
   if(modelLock.current||Object.keys(useChatStore.getState().streaming).length||useChatStore.getState().importingHistory)return
   const current=useSettings.getState();if(model===current.provider.model){setModelOpen(false);return}
   if(!current.modelIds.includes(model))return
   modelLock.current=true;setModelBusy(true);setModelError('')
   try{await setProvider({...current.provider,model});setModelOpen(false);setModelQuery('')}
   catch{setModelError(zh?'切换失败，原配置保留':'Switch failed; existing configuration retained')}
   finally{modelLock.current=false;setModelBusy(false)}
 }
 return <><div ref={mask} className={styles.mask} data-open={open} onClick={closeSessionControls}/>
 <aside ref={panel} className={styles.panel} data-open={open} role="dialog" aria-modal="true" aria-hidden={!open} aria-label={zh?'会话控制':'Session controls'}>
   <div className={styles.header}><strong>{zh?'会话信息':'Session information'}</strong><button type="button" aria-label={zh?'关闭':'Close'} onClick={closeSessionControls}>×</button></div>
   <div className={styles.scroll}>
   <h3>{session?.title||(zh?'新对话':'New conversation')}</h3><small>{messages.filter(m=>m.role==='user').length} {zh?'轮用户消息':'user turns'}</small>
   <section className={styles.card}>
     <div className={styles.metrics}>
       <div><strong>{last?Math.max(0,Math.round((last.updatedAt-last.createdAt)/1000))+'s':'—'}</strong><small>{zh?'最近任务耗时':'Last task duration'}</small></div>
       <div><strong>{fmt(toolSteps)}</strong><small>{zh?'已收到工具结果':'Tool results'}</small></div>
       <div><strong>{fmt(counts?.output)}</strong><small>{zh?'输出 Token':'Output tokens'}</small></div>
     </div>
     <div className={styles.stat}><span>{zh?'最近回复输入':'Latest reply input'}</span><strong>{fmt(input)}</strong></div>
     <div className={styles.stat}><span>{zh?'缓存命中':'Cache hit'}</span><strong>{cacheRate}</strong></div>
     <small>{zh?'以上为实际任务记录及最近回复用量；非实时上下文占用。':'Actual journal and latest reply usage, not live context occupancy.'}{unavailable?(zh?' 任务记录暂不可用。':' Task history unavailable.'):''}</small>
   </section>
   <section className={styles.card}>
     <button type="button" className={styles.item} disabled={streaming||modelBusy||Boolean(runtime?.busy)} aria-expanded={modelOpen} onClick={()=>setModelOpen(v=>!v)}><span>{zh?'模型':'Model'}</span><strong>{provider.model}</strong><span>{modelOpen?'⌄':'›'}</span></button>
     {modelOpen?<div className={styles.modelPicker}><small>{zh?'当前 API 档案的模型；切换影响全局配置，并重置思考/搜索开关。':'Models in the current API profile. Switching changes global settings and resets reasoning/search.'}</small><input type="search" value={modelQuery} onChange={e=>setModelQuery(e.currentTarget.value)} placeholder={zh?'搜索模型':'Search models'} aria-label={zh?'搜索模型':'Search models'}/>{[...new Set([provider.model,...modelIds])].filter(m=>m.toLowerCase().includes(modelQuery.trim().toLowerCase())).slice(0,100).map(model=><button type="button" key={model} aria-pressed={provider.model===model} disabled={streaming||modelBusy||Boolean(runtime?.busy)} onClick={()=>void chooseModel(model)}>{model}{provider.model===model?' ✓':''}</button>)}<button type="button" disabled={streaming||modelBusy} onClick={()=>go('provider')}>{zh?'管理模型与 API 档案':'Manage models & API profiles'}</button>{modelError?<small role="alert">{modelError}</small>:null}</div>:null}
     <button type="button" className={styles.item} disabled={streaming||!canThink} onClick={()=>setThinking(!thinking)}><span>{zh?'深度思考':'Reasoning'}</span><strong>{thinking?(zh?'开启':'On'):(zh?'关闭':'Off')}</strong><span>›</span></button>
     <button type="button" className={styles.item} disabled={streaming||!canSearch} onClick={()=>setSearch(!search)}><span>{zh?'联网搜索':'Search'}</span><strong>{search?(zh?'开启':'On'):(zh?'关闭':'Off')}</strong><span>›</span></button>
     <button type="button" className={styles.item} disabled={!canWorkspace} onClick={openCurrentWorkspace}><span>{zh?'工作区':'Workspace'}</span><strong>{enabled?(zh?'开启':'On'):(zh?'关闭':'Off')}</strong><span>›</span></button>
     <button type="button" className={styles.item} disabled={!canWorkspace} onClick={openCurrentWorkspace}><span>{zh?'权限':'Permissions'}</span><strong>{!enabled?(zh?'工具关闭':'Tools off'):selected.writeTool?(zh?'文本产物修改':'Text output editing'):(zh?'只读 · 单次批准':'Read-only · approval')}</strong><span>›</span></button>
     <button type="button" className={styles.item} onClick={()=>go('harness')}><span>{zh?'主机与引擎':'Host & engine'}</span><strong>{engine==='harness'?(runtime?.runtimeState==='smoke-passed'?(zh?'本机 · 就绪':'Local · ready'):runtime?.runtimeState??'—'):(zh?'直接 API':'Direct API')}</strong><span>›</span></button>
   </section>
   <small>{zh?'当前模型与思考/搜索使用全局配置；尚非独立会话预设。权限仍为现有受控工具模式。':'Model/reasoning/search use global settings, not session-specific presets yet. Existing bounded tool approval remains.'}</small>
   </div><div className={styles.footer}><button type="button" onClick={()=>go('storage')}>{zh?'存储':'Storage'}</button><button type="button" onClick={()=>go('home')}>{zh?'设置':'Settings'}</button><button type="button" onClick={()=>go('about')}>{zh?'更新':'Updates'}</button></div>
 </aside></>
}

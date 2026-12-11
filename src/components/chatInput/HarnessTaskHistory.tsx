import { useEffect, useState } from 'react'
import { openSettings } from '../settings/settingsDialogState.js'
import { useChatStore } from '../../services/chat/store.js'
import { getVisibleMessages } from '../../services/chat/branches.js'
import { Modal } from '../base/Modal.js'
import styles from './ChatInput.module.css'
import { saveOutputToLibrary } from '../../services/harness/extensions.js'
import { readHarnessTasks, readTaskArtifact, exportTaskArtifact, type HarnessTask, type HarnessTaskState } from '../../services/harness/tasks.js'
const stateLabels:Record<HarnessTaskState,[string,string]>={
  running:['执行中','Running'],'waiting-approval':['等待批准','Awaiting approval'],done:['完成','Completed'],
  error:['失败','Failed'],cancelled:['已取消','Cancelled'],interrupted:['进程中断','Interrupted']
}
const eventLabels:Record<string,[string,string]>={
  'task-started':['任务启动','Task started'],'sdk-running':['SDK 开始执行','SDK running'],
  'sdk-idle':['SDK 空闲','SDK idle'],'sdk-subagent-started':['子 Agent 启动','Subagent started'],
  'sdk-subagent-finished':['子 Agent 结束','Subagent finished'],'tool-awaiting-approval':['等待工具批准','Awaiting tool approval'],
  'tool-running':['工具执行','Tool running'],'tool-result-received':['收到工具结果','Tool result received'],
  'tool-done':['工具完成','Tool complete'],'tool-not-used':['未调用工具','No tool used'],
  'tool-rejected':['工具已拒绝','Tool rejected'],'tool-expired':['批准超时','Approval expired'],
  'tool-cancelled':['工具取消','Tool cancelled'],'tool-error':['工具失败','Tool failed'],
  'task-done':['任务完成','Task completed'],'task-error':['任务失败','Task failed'],
  'task-cancelled':['任务取消','Task cancelled'],'process-interrupted':['进程中断，未自动重放','Process interrupted; not replayed'],
  'background-start-failed':['后台服务启动失败','Background service start failed'],'artifact-ready':['生成文件已保存','Generated file saved']
}
export function HarnessTaskHistory({conversationId,zh,onWorkspace,workspaceAvailable}:{conversationId:string;zh:boolean;onWorkspace:()=>void;workspaceAvailable:boolean}){
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState<'home'|'tasks'|'artifacts'|'diagnostics'|'usage'>('home')
  const [reportState,setReportState]=useState('')
  const [reportBusy,setReportBusy]=useState(false)
  const session=useChatStore(s=>s.sessionCache[conversationId])
  const lastReply=session?getVisibleMessages(session).findLast(m=>m.role==='assistant'):undefined
  const counts=lastReply?.role==='assistant'?lastReply.usage?.reportedTokens:undefined
  const [tasks,setTasks]=useState<HarnessTask[]>([])
  const [failed,setFailed]=useState(false)
  const [artifact,setArtifact]=useState<{id:string;text:string}|null>(null)
  const [artifactError,setArtifactError]=useState('')
  const [exporting,setExporting]=useState('')
  const [exported,setExported]=useState('')
  const [savedCopy,setSavedCopy]=useState('')
  const saveCopy=async(id:string)=>{try{const result=await readTaskArtifact(conversationId,id);saveOutputToLibrary('Agent-'+id.slice(-12)+'.txt',result.text);setSavedCopy(id);setArtifactError('')}catch{setArtifactError(id)}}
  const saveArtifact=async(id:string)=>{if(exporting)return;setExporting(id);setArtifactError('');setExported('');try{if(await exportTaskArtifact(conversationId,id))setExported(id)}catch{setArtifactError(id)}finally{setExporting('')}}
  const viewArtifact=async(id:string)=>{setArtifactError('');setArtifact(null);try{const result=await readTaskArtifact(conversationId,id);setArtifact({id,text:result.text})}catch{setArtifactError(id)}}
  useEffect(()=>{
    if(!open||!conversationId)return
    let live=true,timer:ReturnType<typeof setTimeout>
    const poll=async()=>{
      try{const value=await readHarnessTasks(conversationId);if(live){setTasks(value);setFailed(false)}}
      catch{if(live){setTasks([]);setFailed(true)}}
      if(live)timer=setTimeout(poll,1500)
    }
    void poll()
    return()=>{live=false;clearTimeout(timer)}
  },[conversationId,open])
  const lang=zh?0:1
  const hasArtifact=(task:HarnessTask)=>task.state==='done'&&task.events.some(e=>e.kind==='artifact-ready')
  const shown=page==='artifacts'?tasks.filter(hasArtifact):tasks
  const exportReport=async()=>{if(reportBusy||!conversationId)return;setReportBusy(true);setReportState('');try{const native=(window as Window&{Capacitor?:{Plugins?:{ChatDemoHarness?:{exportDiagnostics?:(options:{conversationId:string})=>Promise<{saved:boolean}>}}}}).Capacitor?.Plugins?.ChatDemoHarness;if(!native?.exportDiagnostics)throw Error('UNAVAILABLE');const value=await native.exportDiagnostics({conversationId});setReportState(value.saved?(zh?'诊断文件已保存':'Diagnostics saved'):'')}catch{setReportState(zh?'导出失败':'Export failed')}finally{setReportBusy(false)}}
  return <>
    <button type="button" className={styles.taskHistoryTrigger} aria-label={zh?'工作站功能中心':'Workstation features'} onClick={()=>{setFailed(false);setPage('home');setOpen(true)}} title={zh?'功能中心':'Features'}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
    </button>
    {open?<Modal title={page==='home'?(zh?'工作站功能中心':'Workstation features'):page==='artifacts'?(zh?'产物':'Artifacts'):page==='diagnostics'?(zh?'诊断与日志':'Diagnostics'):page==='usage'?(zh?'最近回复用量':'Latest reply usage'):(zh?'任务记录':'Task history')} closable onBack={page==='home'?undefined:()=>setPage('home')} onClose={()=>{setOpen(false);setArtifact(null);setArtifactError('');setExported('')}} mainClassName={styles.taskHistoryMain}>
      {page==='home'?<div className={styles.featureGrid}>{[
        {name:zh?'任务与轨迹':'Tasks & events',disabled:!conversationId,action:()=>setPage('tasks')},
        {name:zh?'产物':'Artifacts',disabled:!conversationId,action:()=>setPage('artifacts')},
        {name:zh?'工作区':'Workspace',disabled:!workspaceAvailable,action:()=>{setOpen(false);onWorkspace()}},
        {name:zh?'诊断与日志':'Diagnostics',disabled:!conversationId,action:()=>setPage('diagnostics')},
        {name:zh?'最近回复用量':'Latest reply usage',disabled:!conversationId,action:()=>setPage('usage')},
        {name:zh?'本机引擎':'Local engine',disabled:false,action:()=>{setOpen(false);openSettings('harness')}},
        {name:zh?'存储管理':'Storage',disabled:false,action:()=>{setOpen(false);openSettings('storage')}}
      ].map(item=><button type="button" key={item.name} disabled={item.disabled} onClick={item.action}>{item.name}</button>)}</div>:<button type="button" className={styles.featureBack} onClick={()=>setPage('home')}>‹ {zh?'全部功能':'All features'}</button>}
      {page==='usage'?<><small>{zh?'最近一条回复的真实 API 用量（工具任务可能为多次请求合计），不是当前上下文占用。':'Reported usage of the latest reply (may aggregate multiple tool rounds), not current context occupancy.'}</small>{counts?<dl className="storage-rows">{[[zh?'输入':'Input',counts.input],[zh?'输出':'Output',counts.output],[zh?'缓存命中':'Cached',counts.cached],[zh?'未命中':'Uncached',counts.uncached],[zh?'推理':'Reasoning',counts.reasoning]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{typeof value==='number'?value.toLocaleString():'—'}</dd></div>)}</dl>:<p>{zh?'没有可核实的用量明细':'No verified usage available'}</p>}</>:null}
      {page==='diagnostics'?<><p>{zh?'导出当前会话的任务状态、固定错误代码与运行环境。不会包含聊天正文、文件内容、API 地址、密钥或任务 ID。':'Export task state, fixed error codes and runtime metadata, without chat text, file contents, API URLs, keys or task IDs.'}</p><button type="button" disabled={reportBusy} onClick={()=>void exportReport()}>{reportBusy?(zh?'导出中…':'Exporting…'):(zh?'导出诊断 ZIP':'Export diagnostics ZIP')}</button>{reportState?<small role="status">{reportState}</small>:null}</>:null}
      {(page==='tasks'||page==='artifacts')?<>
      {failed?<p role="status">{zh?'任务记录不可用；不影响已显示的聊天结果。':'Task history unavailable; existing chat results are unaffected.'}</p>:shown.length===0?<p>{page==='artifacts'?(zh?'暂无产物':'No artifacts'):(zh?'暂无已记录任务':'No recorded tasks')}</p>:shown.slice().reverse().map(task=><details key={task.id} className={styles.taskHistoryRow}>
        <summary><span>{stateLabels[task.state][lang]} · {task.mode==='read-tool'?(zh?'工具任务':'Tool task'):(zh?'文本':'Text')}</span><time>{new Date(task.createdAt).toLocaleTimeString()} · {Math.max(0,Math.round((task.updatedAt-task.createdAt)/1000))}s</time></summary>
        <div className={styles.taskHistoryEvents}>{task.events.map(event=><div key={event.seq}><small>{new Date(event.at).toLocaleTimeString()} · {event.kind.startsWith("diagnostic-")?(zh?"错误代码：":"Error code: ")+event.kind.slice(11).replaceAll("-","_").toUpperCase():eventLabels[event.kind]?.[lang]??event.kind}</small></div>)}{task.events.some(e=>e.kind.startsWith("diagnostic-"))?<small style={{userSelect:"text",overflowWrap:"anywhere"}}>{zh?"可长按复制错误代码；不含请求内容或密钥。":"Long-press to copy diagnostic codes; no request content or keys."}</small>:null}{task.state==='done'&&task.events.some(e=>e.kind==='artifact-ready')?<><button type="button" onClick={()=>void viewArtifact(task.id)}>{zh?'查看生成文件':'View generated file'}</button><button type="button" disabled={Boolean(exporting)} onClick={()=>void saveArtifact(task.id)}>{exporting===task.id?(zh?'正在保存':'Saving'):(zh?'另存为…':'Save as…')}</button>{exported===task.id?<small role="status">{zh?'已保存到所选位置':'Saved to the selected location'}</small>:null}{artifactError===task.id?<small role="status">{zh?'文件不可用':'File unavailable'}</small>:null}<button type="button" disabled={savedCopy===task.id} onClick={()=>void saveCopy(task.id)}>{savedCopy===task.id?(zh?'已复制到文档库':'Copied to library'):(zh?'复制到文档库':'Copy to document library')}</button>{artifact?.id===task.id?<textarea className={styles.taskArtifactText} readOnly value={artifact.text} aria-label={zh?'生成文件内容，可选择复制':'Generated file text; select to copy'}/>:null}</>:null}</div>
      </details>)}</>:null}
    </Modal>:null}
  </>
}

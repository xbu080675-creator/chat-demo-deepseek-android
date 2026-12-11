import { useEffect, useState } from 'react'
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
export function HarnessTaskHistory({conversationId,zh}:{conversationId:string;zh:boolean}){
  const [open,setOpen]=useState(false)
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
    if(!open)return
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
  return <>
    <button type="button" className={styles.taskHistoryTrigger} aria-label={zh?'打开本会话任务记录':'Open conversation task history'} onClick={()=>{setFailed(false);setOpen(true)}} title={zh?'任务记录':'Task history'}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
    </button>
    {open?<Modal title={zh?'本会话任务记录':'Conversation task history'} closable onClose={()=>{setOpen(false);setArtifact(null);setArtifactError('');setExported('')}} mainClassName={styles.taskHistoryMain}>
      {failed?<p role="status">{zh?'任务记录不可用；不影响已显示的聊天结果。':'Task history unavailable; existing chat results are unaffected.'}</p>:tasks.length===0?<p>{zh?'暂无已记录任务':'No recorded tasks'}</p>:tasks.slice().reverse().map(task=><details key={task.id} className={styles.taskHistoryRow}>
        <summary><span>{stateLabels[task.state][lang]} · {task.mode==='read-tool'?(zh?'工具任务':'Tool task'):(zh?'文本':'Text')}</span><time>{new Date(task.createdAt).toLocaleTimeString()}</time></summary>
        <div className={styles.taskHistoryEvents}>{task.events.map(event=><div key={event.seq}><small>{new Date(event.at).toLocaleTimeString()} · {event.kind.startsWith("diagnostic-")?(zh?"错误代码：":"Error code: ")+event.kind.slice(11).replaceAll("-","_").toUpperCase():eventLabels[event.kind]?.[lang]??event.kind}</small></div>)}{task.events.some(e=>e.kind.startsWith("diagnostic-"))?<small style={{userSelect:"text",overflowWrap:"anywhere"}}>{zh?"可长按复制错误代码；不含请求内容或密钥。":"Long-press to copy diagnostic codes; no request content or keys."}</small>:null}{task.state==='done'&&task.events.some(e=>e.kind==='artifact-ready')?<><button type="button" onClick={()=>void viewArtifact(task.id)}>{zh?'查看生成文件':'View generated file'}</button><button type="button" disabled={Boolean(exporting)} onClick={()=>void saveArtifact(task.id)}>{exporting===task.id?(zh?'正在保存':'Saving'):(zh?'另存为…':'Save as…')}</button>{exported===task.id?<small role="status">{zh?'已保存到所选位置':'Saved to the selected location'}</small>:null}{artifactError===task.id?<small role="status">{zh?'文件不可用':'File unavailable'}</small>:null}<button type="button" disabled={savedCopy===task.id} onClick={()=>void saveCopy(task.id)}>{savedCopy===task.id?(zh?'已复制到文档库':'Copied to library'):(zh?'复制到文档库':'Copy to document library')}</button>{artifact?.id===task.id?<textarea className={styles.taskArtifactText} readOnly value={artifact.text} aria-label={zh?'生成文件内容，可选择复制':'Generated file text; select to copy'}/>:null}</>:null}</div>
      </details>)}
    </Modal>:null}
  </>
}

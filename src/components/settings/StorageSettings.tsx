import {useEffect,useRef,useState} from 'react'
import {readStorage,removeOldRuntime,type RuntimeEntry,type StorageInfo} from '../../services/harness/storage.js'
import {useChatStore} from '../../services/chat/store.js'
import {Modal} from '../base/Modal.js'
import styles from './ProviderSettings.module.css'
const size=(bytes:number)=>bytes>=1e9?(bytes/1e9).toFixed(2)+' GB':(bytes/1e6).toFixed(2)+' MB'
export function StorageSettings({zh}:{zh:boolean}){
  const [info,setInfo]=useState<StorageInfo|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState<RuntimeEntry|null>(null)
  const active=useRef(false),lock=useRef(false)
  const streaming=useChatStore(s=>Object.keys(s.streaming).length>0||s.importingHistory)
  const run=async(name?:string)=>{
    if(lock.current)return
    lock.current=true;setBusy(true);setError('')
    try{const next=name?await removeOldRuntime(name):await readStorage();if(active.current){setInfo(next);setSelected(null)}}
    catch{if(active.current){setInfo(null);setSelected(null);setError(zh?'读取或清理未完成。请结束运行中的任务，确认本机引擎自测通过后刷新。':'Scan or cleanup incomplete. Finish active tasks, verify the engine and refresh.')}}
    finally{lock.current=false;if(active.current)setBusy(false)}
  }
  useEffect(()=>{active.current=true;void run();return()=>{active.current=false}},[])
  const labels:Record<RuntimeEntry['kind'],[string,string]>={current:['当前运行时','Current runtime'],old:['旧运行时','Old runtime'],staging:['过期安装暂存','Stale installation'],retained:['保留版本','Retained version'],unknown:['未识别（保留）','Unknown (retained)']}
  const rows:[string,number][]=info?[
      [zh?'APK 文件':'APK file',info.apkBytes],
      [zh?'全部运行时':'All runtimes',info.runtimeBytes],
      [zh?'可选清理':'Optional cleanup',info.removableBytes],
      [zh?'Agent 会话与产物':'Agent sessions & artifacts',info.sessionBytes],
      [zh?'应用缓存':'App cache',info.cacheBytes],
      [zh?'设备剩余空间':'Free device space',info.availableBytes]
    ]:[]
  return <section className={styles.section}>
    <strong>{zh?'本机存储':'Local storage'}</strong>
    <small>{zh?'统计实际文件逻辑大小，不等同 Android 磁盘分配大小。当前只统计 APK、运行时、Agent 会话目录及应用缓存，不包括所有 WebView 数据和附件。':'Logical file sizes, not Android allocated disk usage. Includes APK, runtime, Agent session directory and app cache, not all WebView data or attachments.'}</small>
    <button type="button" disabled={busy||streaming} onClick={()=>void run()}>{busy?(zh?'处理中…':'Working…'):(zh?'刷新存储统计':'Refresh storage')}</button>
    {error?<small role="alert">{error}</small>:null}
    {info?<><dl className="storage-rows">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{size(value)}</dd></div>)}</dl>
    <small>{zh?'旧运行时可能包含自行安装的依赖或回滚资料，删除不可撤销。当前版本、聊天记录和 API 档案不参与清理。':'Old runtimes may contain custom dependencies or rollback data. Deletion is irreversible; current runtime, chats and API profiles are excluded.'}</small>
    {info.runtimes.map((row,i)=><div key={row.name||i} className="storage-runtime"><strong>{labels[row.kind][zh?0:1]} · {size(row.bytes)}</strong>{row.name?<small>{row.name.slice(0,19)}…</small>:null}{row.removable?<button type="button" data-action="danger" disabled={busy||streaming||!info.ready} onClick={()=>setSelected(row)}>{zh?'清理此目录':'Remove this directory'}</button>:null}</div>)}
    {!info.ready?<small>{zh?'清理前需当前运行时自测通过。':'Cleanup requires a verified current runtime.'}</small>:null}</>:null}
    {selected?<Modal title={zh?'确认清理旧运行时？':'Remove old runtime?'} closable={!busy} onClose={()=>{if(!busy)setSelected(null)}}><p>{size(selected.bytes)} · {selected.name.slice(0,19)}…</p><small>{zh?'仅删除选中的旧目录；可能无法回滚到该版本。':'Only the selected old directory is removed; rollback to it may be unavailable.'}</small><button type="button" disabled={busy||streaming} onClick={()=>void run(selected.name)}>{busy?(zh?'处理中…':'Working…'):(zh?'确认清理':'Confirm removal')}</button></Modal>:null}
  </section>
}

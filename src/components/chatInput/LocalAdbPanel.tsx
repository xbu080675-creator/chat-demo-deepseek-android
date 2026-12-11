import { useEffect,useState } from 'react'
import { getLocalAdbStatus,pairLocalAdb,connectLocalAdb,disconnectLocalAdb,readLocalAdbDisplay,type LocalAdbStatus } from '../../services/harness/extensions.js'
import styles from './ChatInput.module.css'
export function LocalAdbPanel({zh,onRead}:{zh:boolean;onRead:(text:string)=>void}){
  const [status,setStatus]=useState<LocalAdbStatus>('disconnected')
  const [pairPort,setPairPort]=useState(''),[code,setCode]=useState(''),[port,setPort]=useState('')
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  useEffect(()=>{let live=true;const poll=()=>void getLocalAdbStatus().then(v=>{if(live)setStatus(v)}).catch(()=>{});poll();const timer=setInterval(poll,1500);return()=>{live=false;clearInterval(timer)}},[])
  const run=async(action:()=>Promise<LocalAdbStatus>)=>{if(busy)return;setBusy(true);setError('');try{setStatus(await action())}catch{setError(zh?'操作失败：确认 Android 11+ 无线调试、端口、配对码，必要时断开重新配对。':'Failed: check Android 11+ wireless debugging, ports and pairing code; disconnect and pair again if needed.')}finally{setBusy(false)}}
  return <details><summary>{zh?'ADB · 本机无线调试':'ADB · Local wireless debugging'}</summary>
    <small>{zh?'仅连接本机 127.0.0.1。先在无线调试的“使用配对码配对设备”填写配对端口和六位码，再填写无线调试主界面的连接端口。两种端口可能不同。配对码不保存。':'Localhost only. Use the pairing port and six-digit code from Wireless debugging, then the separate connection port. Pairing codes are not stored.'}</small>
    <small role="status">{zh?'状态：':'Status: '}{status==='connected'?(zh?'已连接':'Connected'):status==='paired'?(zh?'已配对':'Paired'):(zh?'未连接':'Disconnected')}</small>
    {status==='disconnected'?<>
      <input inputMode="numeric" aria-label={zh?'配对端口':'Pairing port'} placeholder={zh?'配对端口':'Pairing port'} value={pairPort} onChange={e=>setPairPort(e.currentTarget.value)} />
      <input type="password" autoComplete="off" inputMode="numeric" maxLength={6} aria-label={zh?'六位配对码':'Six-digit pairing code'} placeholder={zh?'六位配对码':'Six-digit pairing code'} value={code} onChange={e=>setCode(e.currentTarget.value)} />
      <button type="button" disabled={busy} onClick={()=>{if(!window.confirm(zh?'确认仅对本机发起无线调试配对？':'Pair with this device only?'))return;const transient=code;setCode('');void run(()=>pairLocalAdb(pairPort,transient))}}>{zh?'配对':'Pair'}</button>
    </>:null}
    {status==='paired'?<><input inputMode="numeric" aria-label={zh?'连接端口':'Connection port'} placeholder={zh?'连接端口（非配对端口）':'Connection port (not pairing port)'} value={port} onChange={e=>setPort(e.currentTarget.value)}/><button type="button" disabled={busy} onClick={()=>{if(window.confirm(zh?'连接本机无线调试服务？':'Connect to local wireless debugging?'))void run(()=>connectLocalAdb(port))}}>{zh?'连接':'Connect'}</button></>:null}
    {status==='connected'?<button type="button" disabled={busy} onClick={()=>{if(!window.confirm(zh?'读取本机屏幕尺寸和密度？':'Read local display size and density?'))return;void run(async()=>{onRead(await readLocalAdbDisplay());return 'connected'})}}>{zh?'读取设备显示信息':'Read display information'}</button>:null}
    {status!=='disconnected'?<button type="button" disabled={busy} onClick={()=>void run(disconnectLocalAdb)}>{zh?'断开连接':'Disconnect'}</button>:null}
    <small>{zh?'断开会结束本次会话；系统的无线调试授权请在 Android 设置中忘记设备。当前仅支持显示诊断，未开放任意设备命令。':'Disconnect ends this session. Forget the paired device in Android settings to revoke system authorization. Display diagnostics only; arbitrary commands are disabled.'}</small>
    {busy?<small role="status">{zh?'处理中…':'Working…'}</small>:null}{error?<small role="alert">{error}</small>:null}
  </details>
}

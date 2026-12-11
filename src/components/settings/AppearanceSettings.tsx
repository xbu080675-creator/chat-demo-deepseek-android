import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../../services/settings.js'
import { decodeArtZip, mascotVisible, readArtPack, setArtPack, setMascotVisible, type ImportedPack } from '../../services/mascotPack.js'
import { SpriteView } from '../mascot/Mascot.js'
import styles from './ProviderSettings.module.css'
export function AppearanceSettings(){
  const zh=useSettings(s=>s.locale==='zh-CN')
  const [visible,setVisible]=useState(mascotVisible)
  const [active,setActive]=useState<ImportedPack|null>(null)
  const [preview,setPreview]=useState<ImportedPack|null>(null)
  const [state,setState]=useState<'idle'|'working'|'thinking'|'waiting'|'done'|'error'>('idle')
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{let alive=true;void readArtPack().then(p=>{if(alive)setActive(p)}).catch(()=>{});return()=>{alive=false}},[])
  const selected=preview??active
  return <section className={styles.section}>
    <strong>{zh?'系统吉祥物':'System mascot'}</strong>
    <label><span>{zh?'显示吉祥物':'Show mascot'}</span><select value={visible?'on':'off'} onChange={e=>{const v=e.target.value==='on';try{setMascotVisible(v);setVisible(v)}catch{setStatus(zh?'无法保存显示偏好':'Could not save visibility')}}}><option value="on">{zh?'开启':'On'}</option><option value="off">{zh?'关闭':'Off'}</option></select></label>
    <div className="appearance-preview"><SpriteView pack={selected} state={state}/></div>
    <label>{zh?'动作预览':'Preview action'}<select value={state} onChange={e=>setState(e.target.value as typeof state)}><option value="idle">{zh?'待机':'Idle'}</option><option value="working">{zh?'生成':'Typing'}</option><option value="thinking">{zh?'思考':'Thinking'}</option><option value="waiting">{zh?'等待':'Waiting'}</option><option value="done">{zh?'完成':'Done'}</option><option value="error">{zh?'失败':'Error'}</option></select></label>
    <strong>{selected?.pack.name??(zh?'默认大肥鱼':'Default mascot')}</strong>
    {selected?<><small>{selected.pack.author} · {selected.pack.license}</small><small>{selected.pack.source}</small></>:<small>CC BY-NC-SA 4.0 · dsh-pet</small>}
    <div className="appearance-actions"><button disabled={busy} type="button" onClick={()=>input.current?.click()}>{zh?'导入 ZIP 美化包':'Import ZIP art pack'}</button><button type="button" disabled={busy} onClick={async()=>{setBusy(true);try{await setArtPack(null);setActive(null);setPreview(null);setStatus(zh?'已恢复默认':'Default restored')}catch{setStatus(zh?'恢复失败':'Restore failed')}finally{setBusy(false)}}}>{zh?'恢复默认':'Restore default'}</button></div>
    <input type="file" ref={input} accept=".zip,application/zip" hidden onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;setBusy(true);setPreview(null);try{if(file.size>32*1024*1024)throw Error('ZIP exceeds 32 MiB');const result=decodeArtZip(new Uint8Array(await file.arrayBuffer()));setPreview(result);setStatus(zh?'预览中，尚未启用':'Preview only, not active')}catch(err){setStatus(err instanceof Error?err.message:String(err))}finally{setBusy(false)}}}/>
    {preview?<button type="button" data-action="primary" disabled={busy} onClick={async()=>{if(!window.confirm(zh?'确认你有权使用此素材包及其许可条款？':'Confirm you have permission to use this artwork under its license?'))return;setBusy(true);try{await setArtPack(preview);setActive(preview);setPreview(null);setStatus(zh?'已启用':'Applied')}catch{setStatus(zh?'保存失败':'Save failed')}finally{setBusy(false)}}}>{zh?'启用预览资源包':'Apply preview pack'}</button>:null}
    <small>{zh?'兼容 DSH Go schema 1 的 pack.json + PNG 精灵图；不含其专属素材，不执行脚本。仅导入合法授权的包。系统减少动态效果自动生效。':'Compatible with DSH Go schema 1 pack.json + PNG sprites. No proprietary artwork or scripts. Import only authorized packs. System reduced-motion preference is respected.'}</small>
    <small role="status">{status}</small>
  </section>
}

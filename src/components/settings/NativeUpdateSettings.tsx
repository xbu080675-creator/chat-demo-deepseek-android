import {useEffect,useState} from 'react'
import {nativeUpdater,type UpdateChannel,type UpdateState} from '../../services/updates.js'
import {useChatStore} from '../../services/chat/store.js'
const key='chat-demo:update-source-v1'
function initial(){try{const s=JSON.parse(localStorage.getItem(key)??'{}');return {channel:(s.channel==='stable'?'stable':'test') as UpdateChannel,mirror:typeof s.mirror==='string'?s.mirror:''}}catch{return {channel:'test' as UpdateChannel,mirror:''}}}
export function NativeUpdateSettings({zh}:{zh:boolean}){
 const [source,setSource]=useState(initial),[status,setStatus]=useState<UpdateState|null>(null),[notice,setNotice]=useState('')
 const streaming=useChatStore(s=>Object.keys(s.streaming).length>0||s.importingHistory)
 const plugin=nativeUpdater()
 useEffect(()=>{if(!plugin)return;let live=true;const poll=()=>void plugin.updateStatus().then(s=>{if(live)setStatus(s)}).catch(()=>{});poll();const id=window.setInterval(poll,500);return()=>{live=false;clearInterval(id)}},[])
 if(!plugin)return null
 const busy=!!status?.busy
 const matches=!!status&&status.channel===source.channel&&status.source===(source.mirror.trim()||'github')
 const updateSource=(value:typeof source)=>{setSource(value);try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
 const action=async(fn:()=>Promise<UpdateState>)=>{setNotice('');try{setStatus(await fn())}catch{setNotice(zh?'操作未完成，请刷新或重新检查。':'Operation incomplete; check again.')}}
 const labels:Record<UpdateState['state'],[string,string]>={idle:['尚未检查','Not checked'],checking:['检查中','Checking'],current:['没有可用新版','No available newer release'],available:['发现新版本','Update available'],downloading:['正在下载','Downloading'],verifying:['验证文件与签名','Verifying file and signature'],ready:['验证通过，可安装','Verified, ready to install'],error:['更新失败','Update failed'],cancelled:['已取消','Cancelled']}
 const size=(n:number)=>(n/1e6).toFixed(1)+' MB'
 return <>
 <label>{zh?'更新渠道':'Update channel'}<select value={source.channel} disabled={busy} onChange={e=>updateSource({...source,channel:e.target.value==='test'?'test':'stable'})}><option value="stable">{zh?'正式版':'Stable'}</option><option value="test">{zh?'测试版（独立预发行）':'Test prerelease'}</option></select></label>
 <label>{zh?'HTTPS 加速镜像（可选）':'HTTPS mirror (optional)'}<input type="url" value={source.mirror} disabled={busy} placeholder="https://mirror.example/updates/" onChange={e=>updateSource({...source,mirror:e.target.value})}/></label>
 <small>{zh?'留空使用 GitHub。镜像需提供 stable.json / test.json 与 APK，并以 / 结尾。不会向镜像发送 API 密钥。测试版通过独立预发行渠道分发。国内镜像需部署后填写，尚无默认站点。':'Leave blank for GitHub. Mirror must serve stable.json / test.json and APK, with trailing /. No API keys are sent. Test builds use independent prereleases. Configure a deployed mirror; no default mirror is available.'}</small>
 <button type="button" disabled={busy} onClick={()=>void action(()=>plugin.checkUpdate({channel:source.channel,mirror:source.mirror.trim()}))}>{zh?'检查更新':'Check update'}</button>
 {status?<><small role="status">{labels[status.state][zh?0:1]}{status.version?' · v'+status.version:''}{status.error?' · '+status.error:''}{status.source?' · '+(status.source==='github'?'GitHub':(zh?'自定义镜像':'Custom mirror')):''}</small>
 {status.total>0?<><small>{size(status.received)} / {size(status.total)}</small><progress max={status.total} value={Math.min(status.received,status.total)} style={{width:'100%'}}/></>:null}
 {status.state==='available'&&matches?<button type="button" disabled={busy} onClick={()=>void action(()=>plugin.downloadUpdate())}>{zh?'下载 APK':'Download APK'}</button>:null}
 {busy?<button type="button" onClick={()=>void action(()=>plugin.cancelUpdate())}>{zh?'取消':'Cancel'}</button>:null}
 {status.state==='ready'&&matches?<button type="button" disabled={busy||streaming} onClick={async()=>{setNotice('');try{const v=await plugin.installUpdate();setNotice(v.permissionRequired?(zh?'请允许此应用安装未知来源应用，返回后再点安装。':'Allow installs from this app, then return and tap install again.'):(zh?'请在系统安装界面确认。':'Confirm in Android installer.'))}catch{setNotice(zh?'安装器未启动或校验失败':'Installer or verification failed')}}}>{zh?'安装已验证更新':'Install verified update'}</button>:null}</>:null}
 {status&&!busy&&!matches&&['available','ready'].includes(status.state)?<small>{zh?'更新来源已更改，请重新检查后再下载或安装。':'Update source changed; check again before downloading or installing.'}</small>:null}
 {notice?<small role="status">{notice}</small>:null}
 <small>{zh?'下载在应用进程内进行，可离开设置页；系统杀进程会中断，不自动续传。安装将交给系统确认，不静默安装。':'Download runs in app process and can leave settings; process death interrupts it. No automatic resume or silent install.'}</small>
 </>
}

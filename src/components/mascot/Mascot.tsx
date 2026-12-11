import { useEffect, useState } from 'react'
import './mascot.css'
type MascotState='idle'|'working'|'done'|'error'
export function Mascot({state,compact=false}:{state:MascotState;compact?:boolean}){
  const [visible,setVisible]=useState(()=>{try{return localStorage.getItem('chat-demo:mascot-hidden')!=='true'}catch{return true}})
  const [reduced,setReduced]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{const media=window.matchMedia('(prefers-reduced-motion: reduce)');const change=()=>setReduced(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[])
  useEffect(()=>setFailed(false),[state,reduced])
  useEffect(()=>{const change=()=>{try{setVisible(localStorage.getItem('chat-demo:mascot-hidden')!=='true')}catch{}};window.addEventListener('mascot-visibility',change);return()=>window.removeEventListener('mascot-visibility',change)},[])
  const art=state==='idle'||reduced?'idle.png':state+'.gif'
  return <div className={'system-mascot'+(compact?' system-mascot-compact':'')} data-state={state}>
    {visible&&!failed?<img src={'./mascot/'+art} alt="大肥鱼 · 非官方鲸鱼娘" onError={()=>setFailed(true)}/>:null}
    {!compact?<div className="system-mascot-controls"><button type="button" onClick={()=>{const next=!visible;setVisible(next);try{localStorage.setItem('chat-demo:mascot-hidden',String(!next));window.dispatchEvent(new Event('mascot-visibility'))}catch{}}}>{visible?'隐藏大肥鱼':'显示大肥鱼'}</button><a href="./mascot/ATTRIBUTION.md" target="_blank" rel="noreferrer">素材署名 · CC BY-NC-SA</a></div>:null}
  </div>
}

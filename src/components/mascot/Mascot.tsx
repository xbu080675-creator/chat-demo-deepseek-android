import { useEffect, useRef, useState } from 'react'
import { mascotVisible, parseArtPack, readArtPack, type ArtPack, type ImportedPack } from '../../services/mascotPack.js'
import './mascot.css'
type MascotState='idle'|'working'|'done'|'error'|'thinking'|'waiting'
const names:Record<MascotState,string>={idle:'idle',working:'typing',done:'happy',error:'error',thinking:'thinking',waiting:'notification'}
export function SpriteView({pack,state='idle',compact=false}:{pack:ImportedPack|null;state?:MascotState;compact?:boolean}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const [fallback,setFallback]=useState<ArtPack|null>(null)
  const manifest=pack?.pack??fallback
  useEffect(()=>{if(pack||fallback)return;let alive=true;void fetch('./mascot/pack.json').then(r=>{if(!r.ok)throw Error('No bundled pack');return r.json()}).then(p=>{if(alive)setFallback(parseArtPack(p))}).catch(()=>{});return()=>{alive=false}},[pack,fallback])
  useEffect(()=>{
    const el=canvas.current;if(!el||!manifest)return
    const anim=manifest.animations[names[state]]??manifest.animations.idle
    const ctx=el.getContext('2d');if(!ctx)return
    let active=true,frame=0,last=0,raf=0,loaded=false
    const media=matchMedia('(prefers-reduced-motion: reduce)')
    const size=compact?88:160
    const ratio=Math.min(3,devicePixelRatio||1);el.width=size*ratio;el.height=size*ratio
    const image=new Image()
    const blob=pack?.sheets[anim.sheet]
    const url=blob?URL.createObjectURL(blob):'./mascot/'+anim.sheet
    const draw=()=>{
      ctx.clearRect(0,0,el.width,el.height);ctx.imageSmoothingEnabled=!manifest.pixelArt;ctx.imageSmoothingQuality='high'
      const scale=Math.min(el.width/manifest.canvas.w,el.height/manifest.canvas.h)
      const ox=el.width/2-manifest.anchor.x*scale,oy=el.height-manifest.anchor.baseline*scale
      const n=anim.frames[frame].i
      ctx.drawImage(image,(n%anim.cols)*anim.frameW,Math.floor(n/anim.cols)*anim.frameH,anim.frameW,anim.frameH,ox+anim.box.x*scale,oy+anim.box.y*scale,anim.box.w*scale,anim.box.h*scale)
    }
    const tick=(time:number)=>{
      if(!active||!loaded)return
      if(document.hidden){last=time;raf=requestAnimationFrame(tick);return}
      if(media.matches){frame=0;draw();return}
      if(!last)last=time
      let changed=false
      while(time-last>=anim.frames[frame].ms){
        last+=anim.frames[frame].ms;changed=true
        if(frame===anim.frames.length-1){if(!anim.loop){draw();return}frame=0}else frame++
        if(time-last>30000){last=time;break}
      }
      if(changed)draw()
      raf=requestAnimationFrame(tick)
    }
    const restart=()=>{cancelAnimationFrame(raf);frame=0;last=0;if(loaded){draw();if(!media.matches)raf=requestAnimationFrame(tick)}}
    media.addEventListener('change',restart)
    image.onload=()=>{if(active){loaded=true;restart()}}
    image.onerror=()=>{ctx.clearRect(0,0,el.width,el.height)}
    image.src=url
    return()=>{active=false;cancelAnimationFrame(raf);media.removeEventListener('change',restart);if(blob)URL.revokeObjectURL(url)}
  },[manifest,pack,state,compact])
  return <canvas ref={canvas} className="system-mascot-canvas" aria-label={manifest?.name??'大肥鱼'} role="img"/>
}
export function Mascot({state,compact=false}:{state:MascotState;compact?:boolean}){
  const [visible,setVisible]=useState(mascotVisible)
  const [pack,setPack]=useState<ImportedPack|null>(null)
  useEffect(()=>{let active=true;const refresh=()=>void readArtPack().then(p=>{if(active)setPack(p)}).catch(()=>{});const visibility=()=>setVisible(mascotVisible());refresh();window.addEventListener('mascot-pack',refresh);window.addEventListener('mascot-visibility',visibility);return()=>{active=false;window.removeEventListener('mascot-pack',refresh);window.removeEventListener('mascot-visibility',visibility)}},[])
  return visible?<div className={'system-mascot'+(compact?' system-mascot-compact':'')} data-state={state}><SpriteView pack={pack} state={state} compact={compact}/></div>:null
}

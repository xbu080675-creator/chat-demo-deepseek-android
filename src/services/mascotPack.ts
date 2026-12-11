import { unzipSync } from 'fflate'
import { openDB } from 'idb'
type Box={x:number;y:number;w:number;h:number}
export type Sprite={sheet:string;frameW:number;frameH:number;cols:number;box:Box;loop:boolean;frames:{i:number;ms:number}[]}
export type ArtPack={schema:1;id:string;name:string;author:string;license:string;source:string;pixelArt:boolean;canvas:{w:number;h:number};anchor:{x:number;baseline:number};animations:Record<string,Sprite>}
export type ImportedPack={pack:ArtPack;sheets:Record<string,Blob>}
const record=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid pack object');return v as Record<string,unknown>}
const integer=(v:unknown,min:number,max:number)=>{if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)throw Error('Invalid pack dimension or frame');return v}
const num=(v:unknown,min:number,max:number)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Invalid pack anchor');return v}
const str=(v:unknown,max:number)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('Invalid pack metadata');return v}
export function parseArtPack(value:unknown):ArtPack{
  const p=record(value),canvas=record(p.canvas),anchor=record(p.anchor)
  if(p.schema!==1)throw Error('Unsupported pack schema')
  const w=integer(canvas.w,1,1024),h=integer(canvas.h,1,1024)
  const animations:Record<string,Sprite>=Object.create(null)
  const entries=Object.entries(record(p.animations))
  if(!entries.length||entries.length>64)throw Error('Invalid animation count')
  for(const [key,raw] of entries){
    if(!/^[a-zA-Z0-9_-]{1,64}$/.test(key))throw Error('Invalid animation name')
    const s=record(raw),box=record(s.box),sheet=str(s.sheet,120)
    if(!/^[a-zA-Z0-9_-]+\.png$/i.test(sheet))throw Error('Unsafe sheet path')
    const x=integer(box.x,0,w-1),y=integer(box.y,0,h-1),bw=integer(box.w,1,w-x),bh=integer(box.h,1,h-y)
    if(!Array.isArray(s.frames)||!s.frames.length||s.frames.length>1000||typeof s.loop!=='boolean')throw Error('Invalid frames')
    const frames=s.frames.map(v=>{const q=record(v);return {i:integer(q.i,0,4095),ms:integer(q.ms,10,30000)}})
    animations[key]={sheet,frameW:integer(s.frameW,1,2048),frameH:integer(s.frameH,1,2048),cols:integer(s.cols,1,256),box:{x,y,w:bw,h:bh},loop:s.loop,frames}
  }
  if(!Object.hasOwn(animations,'idle'))throw Error('Missing idle animation')
  return {schema:1,id:str(p.id,120),name:str(p.name,120),author:str(p.author,240),license:str(p.license,1000),source:typeof p.source==='string'?p.source.slice(0,1000):'',pixelArt:p.pixelArt===true,canvas:{w,h},anchor:{x:num(anchor.x,0,w),baseline:num(anchor.baseline,0,h)},animations}
}
export function checkSheet(bytes:Uint8Array,sprites:Sprite[]){
  if(bytes.length<33||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||String.fromCharCode(...bytes.slice(12,16))!=='IHDR')throw Error('Invalid PNG')
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const w=dv.getUint32(16),h=dv.getUint32(20)
  if(!w||!h||w>8192||h>8192||w*h>16000000)throw Error('PNG exceeds limits')
  for(const s of sprites)if(s.cols*s.frameW>w||s.frames.some(q=>(Math.floor(q.i/s.cols)+1)*s.frameH>h))throw Error('Frame outside PNG')
  return w*h
}
export function decodeArtZip(bytes:Uint8Array):ImportedPack{
  if(bytes.length>32*1024*1024)throw Error('ZIP exceeds 32 MiB')
  let expanded=0,count=0
  const archive=unzipSync(bytes,{filter:f=>{
    if(++count>256||f.name.length>240||f.name.includes('\\')||f.name.startsWith('/')||f.name.split('/').some(x=>x==='..'))throw Error('Unsafe ZIP path')
    if(!/(^|\/)(pack\.json|[a-zA-Z0-9_-]+\.png)$/i.test(f.name))return false
    expanded+=f.originalSize
    if(expanded>64*1024*1024)throw Error('Expanded ZIP exceeds 64 MiB')
    return true
  }})
  const manifests=Object.keys(archive).filter(n=>/(^|\/)pack\.json$/.test(n))
  if(manifests.length!==1)throw Error('ZIP must contain exactly one pack.json')
  const path=manifests[0],prefix=path.slice(0,-'pack.json'.length)
  if(archive[path].length>512*1024)throw Error('Manifest too large')
  const pack=parseArtPack(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(archive[path])))
  const sheets:Record<string,Blob>=Object.create(null);let pixels=0
  for(const sheet of new Set(Object.values(pack.animations).map(a=>a.sheet))){
    const data=archive[prefix+sheet]
    if(!data)throw Error('Missing sheet '+sheet)
    pixels+=checkSheet(data,Object.values(pack.animations).filter(s=>s.sheet===sheet))
    if(pixels>64000000)throw Error('Total sheet pixels exceed limit')
    sheets[sheet]=new Blob([new Uint8Array(data).buffer],{type:'image/png'})
  }
  return {pack,sheets}
}
const db=()=>openDB('chat-demo-art-packs',1,{upgrade(db){db.createObjectStore('packs')}})
export async function readArtPack():Promise<ImportedPack|null>{const store=await db();try{return await store.get('packs','active')??null}finally{store.close()}}
export async function setArtPack(pack:ImportedPack|null){const store=await db();try{if(pack)await store.put('packs',pack,'active');else await store.delete('packs','active')}finally{store.close()}window.dispatchEvent(new Event('mascot-pack'))}
export function mascotVisible(){try{return localStorage.getItem('chat-demo:mascot-hidden')!=='true'}catch{return true}}
export function setMascotVisible(v:boolean){localStorage.setItem('chat-demo:mascot-hidden',String(!v));window.dispatchEvent(new Event('mascot-visibility'))}

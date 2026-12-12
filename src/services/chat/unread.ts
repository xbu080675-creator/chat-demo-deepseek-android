import {create} from 'zustand'
import {useChatStore} from './store.js'
import {getVisibleMessages} from './branches.js'
const KEY='chat-demo:unread-sessions-v1'
function initial():string[]{
  try{const v:unknown=JSON.parse(localStorage.getItem(KEY)??'[]');return Array.isArray(v)?[...new Set(v.filter((x):x is string=>typeof x==='string'&&x.length>0&&x.length<=256))].slice(-2000):[]}catch{return []}
}
export const useUnreadSessions=create<{ids:string[]}>(()=>({ids:initial()}))
function save(ids:string[]){
  const old=useUnreadSessions.getState().ids
  if(ids.length===old.length&&ids.every((x,i)=>x===old[i]))return
  useUnreadSessions.setState({ids})
  try{localStorage.setItem(KEY,JSON.stringify(ids))}catch{/* memory fallback */}
}
/** Only a real completed assistant reply in another/hidden conversation is unread.
 * No initial history backfill, no unread on stopped/failed streams or deleted sessions. */
export function bindUnreadSessions(){
  const markSeen=()=>{const s=useChatStore.getState();if(document.visibilityState==='visible'&&s.activeId)save(useUnreadSessions.getState().ids.filter(x=>x!==s.activeId))}
  const unsubscribe=useChatStore.subscribe((s,prev)=>{
    if(!s.ready)return
    const present=new Set(s.sessions.map(x=>x.id))
    const ids=new Set(useUnreadSessions.getState().ids.filter(x=>present.has(x)))
    if(!s.importingHistory&&!prev.importingHistory){
      for(const id of Object.keys(prev.streaming)){
        if(Object.hasOwn(s.streaming,id)||!present.has(id))continue
        const session=s.sessionCache[id],reply=session?getVisibleMessages(session).at(-1):undefined
        if(reply?.role==='assistant'&&reply.status==='done'&&(s.activeId!==id||document.visibilityState!=='visible'))ids.add(id)
      }
    }
    if(s.activeId&&document.visibilityState==='visible')ids.delete(s.activeId)
    save([...ids].slice(-2000))
  })
  document.addEventListener('visibilitychange',markSeen)
  markSeen()
  return()=>{unsubscribe();document.removeEventListener('visibilitychange',markSeen)}
}

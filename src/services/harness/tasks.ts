/** A read-only task metadata contract. No task submission, automatic model calls,
 * role persona, tool output, or credentials are exposed by this service. */
export type HarnessTaskState='running'|'waiting-approval'|'done'|'error'|'cancelled'|'interrupted'
export type HarnessTaskEvent={seq:number;at:number;kind:string;state:HarnessTaskState}
export type HarnessTask={id:string;mode:'text'|'read-tool';createdAt:number;updatedAt:number;sequence:number;state:HarnessTaskState;events:HarnessTaskEvent[]}
const states=new Set<string>(['running','waiting-approval','done','error','cancelled','interrupted'])
const isState=(v:unknown):v is HarnessTaskState=>typeof v==='string'&&states.has(v)
const isInt=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0
function object(v:unknown):v is Record<string,unknown>{return typeof v==='object'&&v!==null&&!Array.isArray(v)}
export function validateHarnessTasks(value:unknown):HarnessTask[]{
  if(!object(value)||!Array.isArray(value.tasks)||value.tasks.length>24)throw Error('TASK_HISTORY_INVALID')
  const ids=new Set<string>()
  return value.tasks.map((row:unknown)=>{
    if(!object(row)||typeof row.id!=='string'||! /^[A-Za-z0-9_-]{1,100}$/.test(row.id)||ids.has(row.id)||
      (row.mode!=='text'&&row.mode!=='read-tool')||!isState(row.state)||!isInt(row.createdAt)||!isInt(row.updatedAt)||
      !isInt(row.sequence)||!Array.isArray(row.events)||row.events.length===0||row.events.length>64)throw Error('TASK_HISTORY_INVALID')
    ids.add(row.id)
    let last=0
    const events=row.events.map((event:unknown)=>{
      if(!object(event)||!isInt(event.seq)||event.seq<=last||(last!==0&&event.seq!==last+1)||!isInt(event.at)||
        typeof event.kind!=='string'||! /^[a-z][a-z0-9-]{0,63}$/.test(event.kind)||!isState(event.state))throw Error('TASK_EVENT_INVALID')
      last=event.seq
      return {seq:event.seq,at:event.at,kind:event.kind,state:event.state}
    })
    const tail=events[events.length-1]
    if(last!==row.sequence||tail.state!==row.state||tail.at!==row.updatedAt)throw Error('TASK_HISTORY_INVALID')
    return {id:row.id,mode:row.mode,createdAt:row.createdAt,updatedAt:row.updatedAt,sequence:row.sequence,state:row.state,events}
  })
}
export async function readHarnessTasks(conversationId:string):Promise<HarnessTask[]>{
  if(!conversationId)throw Error('TASK_CONVERSATION_REQUIRED')
  const native=(window as Window & {Capacitor?:{Plugins?:{ChatDemoHarness?:{taskHistory?:(options:{conversationId:string})=>Promise<unknown>}}}}).Capacitor?.Plugins?.ChatDemoHarness
  if(!native?.taskHistory)throw Error('TASK_HISTORY_UNAVAILABLE')
  return validateHarnessTasks(await native.taskHistory({conversationId}))
}

/** Explicit user access to an actual, completed task's output. No automatic sharing. */
export async function readTaskArtifact(conversationId:string,taskId:string):Promise<{name:string;text:string}>{
  if(!conversationId||!/^[A-Za-z0-9_-]{1,100}$/.test(taskId))throw Error('ARTIFACT_UNAVAILABLE')
  const native=(window as Window & {Capacitor?:{Plugins?:{ChatDemoHarness?:{readTaskArtifact?:(options:{conversationId:string;taskId:string})=>Promise<unknown>}}}}).Capacitor?.Plugins?.ChatDemoHarness
  if(!native?.readTaskArtifact)throw Error('ARTIFACT_UNAVAILABLE')
  const result=await native.readTaskArtifact({conversationId,taskId})
  if(!object(result)||result.name!=='chatdemo-output.txt'||typeof result.text!=='string'||new TextEncoder().encode(result.text).length>16384)throw Error('ARTIFACT_INVALID')
  return {name:result.name,text:result.text}
}

export async function exportTaskArtifact(conversationId:string,taskId:string):Promise<boolean>{
  if(!conversationId||!/^[A-Za-z0-9_-]{1,100}$/.test(taskId))throw Error('ARTIFACT_UNAVAILABLE')
  const native=(window as Window & {Capacitor?:{Plugins?:{ChatDemoHarness?:{exportTaskArtifact?:(options:{conversationId:string;taskId:string})=>Promise<unknown>}}}}).Capacitor?.Plugins?.ChatDemoHarness
  if(!native?.exportTaskArtifact)throw Error('ARTIFACT_EXPORT_UNAVAILABLE')
  const result=await native.exportTaskArtifact({conversationId,taskId})
  if(!object(result)||typeof result.saved!=='boolean')throw Error('ARTIFACT_EXPORT_INVALID')
  return result.saved
}

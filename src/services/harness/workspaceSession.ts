import { create } from 'zustand'
import type { HarnessExtensions } from './extensions.js'
import type { WorkspaceText } from './workspaceInput.js'

export type WorkspaceSession={writeTool:boolean;extensions:HarnessExtensions;workspaceText:WorkspaceText|null}
export const EMPTY_WORKSPACE:WorkspaceSession={writeTool:false,extensions:{},workspaceText:null}
// Only the on/off preference is persisted. File copies and extension selections
// stay in memory and are scoped to their conversation; never persist credentials.
export const useWorkspaceSessions=create<{sessions:Map<string|null,WorkspaceSession>}>(()=>({sessions:new Map()}))
export const getWorkspaceSession=(id:string|null)=>useWorkspaceSessions.getState().sessions.get(id)??EMPTY_WORKSPACE
export function updateWorkspaceSession(id:string|null,patch:Partial<WorkspaceSession>){
  useWorkspaceSessions.setState(state=>{
    const sessions=new Map(state.sessions)
    sessions.set(id,{...getWorkspaceSession(id),...patch})
    return {sessions}
  })
}
export function clearWorkspaceSession(id?:string|null){
  useWorkspaceSessions.setState(state=>{
    const sessions=id===undefined?new Map<string|null,WorkspaceSession>():new Map(state.sessions)
    if(id!==undefined)sessions.delete(id)
    return {sessions}
  })
}
export function retainedExtensions(value:HarnessExtensions):HarnessExtensions{
  // These are capabilities/selections, never an approval or a replay instruction.
  const {documents,skillName,skillText,localMcp,maxCalls}=value
  return {documents,skillName,skillText,localMcp,maxCalls}
}
export function finishWorkspaceTurn(from:string|null,to:string){
  useWorkspaceSessions.setState(state=>{
    const sessions=new Map(state.sessions)
    const old=sessions.get(from)
    if(old){
      sessions.delete(from)
      sessions.set(to,{...old,extensions:retainedExtensions(old.extensions)})
    }
    return {sessions}
  })
}
export function discardTransientWorkspaceSelections(id:string|null){
  const old=getWorkspaceSession(id)
  updateWorkspaceSession(id,{extensions:retainedExtensions(old.extensions)})
}

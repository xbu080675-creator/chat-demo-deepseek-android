/** A turn-local text copy, never an arbitrary filesystem path or upload. */
export type WorkspaceText={name:string;text:string}
export const WORKSPACE_TEXT_LIMIT=8192
export async function readWorkspaceText(file:Pick<File,'name'|'size'|'arrayBuffer'>):Promise<WorkspaceText>{
  if(file.size<1||file.size>WORKSPACE_TEXT_LIMIT)throw Error('WORKSPACE_FILE_LIMIT')
  const data=await file.arrayBuffer()
  if(data.byteLength<1||data.byteLength>WORKSPACE_TEXT_LIMIT||data.byteLength!==file.size)throw Error('WORKSPACE_FILE_LIMIT')
  const text=new TextDecoder('utf-8',{fatal:true}).decode(data)
  if(!text.trim()||text.includes('\u0000'))throw Error('WORKSPACE_FILE_INVALID')
  return {name:file.name.slice(0,160),text}
}

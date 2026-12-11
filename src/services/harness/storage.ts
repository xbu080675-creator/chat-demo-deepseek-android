export type RuntimeEntry={name:string;kind:'current'|'old'|'staging'|'retained'|'unknown';bytes:number;removable:boolean}
export type StorageInfo={runtimes:RuntimeEntry[];runtimeBytes:number;removableBytes:number;sessionBytes:number;cacheBytes:number;apkBytes:number;availableBytes:number;ready:boolean}
type Bridge={storageInfo:()=>Promise<unknown>;removeOldRuntime:(options:{name:string;confirmed:boolean})=>Promise<unknown>}
function bridge():Bridge{
  const value=(window as Window & {Capacitor?:{Plugins?:{ChatDemoHarness?:Bridge}}}).Capacitor?.Plugins?.ChatDemoHarness
  if(!value)throw Error('STORAGE_UNAVAILABLE')
  return value
}
const amount=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0
export function validateStorage(value:unknown):StorageInfo{
  if(!value||typeof value!=='object')throw Error('STORAGE_INVALID')
  const v=value as StorageInfo
  if(!Array.isArray(v.runtimes)||v.runtimes.length>128||typeof v.ready!=='boolean'||![v.runtimeBytes,v.removableBytes,v.sessionBytes,v.cacheBytes,v.apkBytes,v.availableBytes].every(amount))throw Error('STORAGE_INVALID')
  for(const row of v.runtimes){
    if(!row||typeof row.name!=='string'||!['current','old','staging','retained','unknown'].includes(row.kind)||!amount(row.bytes)||typeof row.removable!=='boolean')throw Error('STORAGE_INVALID')
    if(row.removable&&(!/^(v[12]-[a-f0-9]{64}|staging-v[12]-[0-9]+)$/.test(row.name)||!['old','staging'].includes(row.kind)))throw Error('STORAGE_INVALID')
  }
  if(v.runtimeBytes!==v.runtimes.reduce((n,x)=>n+x.bytes,0)||v.removableBytes!==v.runtimes.filter(x=>x.removable).reduce((n,x)=>n+x.bytes,0))throw Error('STORAGE_INVALID')
  return v
}
export const readStorage=async()=>validateStorage(await bridge().storageInfo())
export const removeOldRuntime=async(name:string)=>validateStorage(await bridge().removeOldRuntime({name,confirmed:true}))

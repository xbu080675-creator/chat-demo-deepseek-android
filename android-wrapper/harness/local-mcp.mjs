// Fixed built-in MCP stdio server. No file, network, process or eval operations.
// It accepts only bounded data arguments; never starts user-supplied programs.
import { createInterface } from 'node:readline'
const tools=[
 {name:'text_metrics',description:'Count Unicode code points, UTF-8 bytes, lines and whitespace-separated words in supplied text.',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false}},
 {name:'json_format',description:'Validate and format supplied JSON text; not executable JavaScript.',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text'],additionalProperties:false}},
 {name:'number_stats',description:'Calculate count, minimum, maximum, mean and median for a finite array of numbers.',inputSchema:{type:'object',properties:{values:{type:'array',items:{type:'number'},minItems:1,maxItems:256}},required:['values'],additionalProperties:false}}
]
const reply=(id,result)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n')
const error=(id,code,message)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,error:{code,message}})+'\n')
const result=text=>({content:[{type:'text',text:JSON.stringify(text)}]})
function compute(name,args){
 if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==1)throw Error('INVALID_ARGUMENTS')
 if(name==='text_metrics'||name==='json_format'){
   const text=args.text
   if(typeof text!=='string'||Buffer.byteLength(text)>8192||text.includes('\0'))throw Error('TEXT_LIMIT')
   if(name==='text_metrics')return {codePoints:[...text].length,utf8Bytes:Buffer.byteLength(text),lines:text?text.split(/\r\n|\r|\n/).length:0,words:text.trim()?text.trim().split(/\s+/u).length:0}
   // Limit serialized output independently of input, including pathological nesting.
   const formatted=JSON.stringify(JSON.parse(text),null,2)
   if(Buffer.byteLength(formatted)>16384)throw Error('OUTPUT_LIMIT')
   return {formatted}
 }
 if(name==='number_stats'){
   const values=args.values
   if(!Array.isArray(values)||!values.length||values.length>256||values.some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e100))throw Error('VALUES_INVALID')
   const sorted=values.slice().sort((a,b)=>a-b),n=sorted.length,m=Math.floor(n/2)
   return {count:n,min:sorted[0],max:sorted[n-1],mean:sorted.reduce((s,v)=>s+v/n,0),median:n%2?sorted[m]:sorted[m-1]/2+sorted[m]/2}
 }
 throw Error('UNKNOWN_TOOL')
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false})
let ready=false,initialized=false,calls=0
for await(const line of input){
 if(Buffer.byteLength(line)>65536)break
 let msg
 try{msg=JSON.parse(line)}catch{continue}
 if(!msg||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')continue
 const id=msg.id,hasId=typeof id==='string'||typeof id==='number'
 if(msg.method==='initialize'&&hasId&&!initialized){
   initialized=true;reply(id,{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'chatdemo-local-data',version:'1.0.0'}});continue
 }
 if(msg.method==='notifications/initialized'&&initialized&&!hasId){ready=true;continue}
 if(!hasId)continue
 if(msg.method==='ping'){reply(id,{});continue}
 if(!ready){error(id,-32000,'NOT_INITIALIZED');continue}
 if(msg.method==='tools/list'){reply(id,{tools});continue}
 if(msg.method!=='tools/call'){error(id,-32601,'METHOD_NOT_FOUND');continue}
 if(++calls>8){error(id,-32000,'CALL_LIMIT');continue}
 try{reply(id,result(compute(msg.params?.name,msg.params?.arguments)))}catch{reply(id,{isError:true,content:[{type:'text',text:'Invalid input or output limit exceeded.'}]})}
}

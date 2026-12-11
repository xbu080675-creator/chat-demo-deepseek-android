import test from 'node:test'
import assert from 'node:assert/strict'
import { parseArtPack, checkSheet, decodeArtZip } from '../src/services/mascotPack.ts'
import { zipSync, strToU8 } from 'fflate'
const pack=()=>({schema:1,id:'fixture',name:'Fixture',author:'Test',license:'CC0',source:'',pixelArt:true,canvas:{w:69,h:66},anchor:{x:35.5,baseline:60},animations:{idle:{sheet:'idle.png',frameW:52,frameH:49,cols:13,box:{x:12,y:12,w:52,h:49},loop:true,frames:[{i:0,ms:700},{i:12,ms:60}]}}})
function pngHeader(w,h){const b=new Uint8Array(33);b.set([137,80,78,71,13,10,26,10],0);b.set([73,72,68,82],12);const d=new DataView(b.buffer);d.setUint32(16,w);d.setUint32(20,h);return b}
test('DSH Go schema uses fractional anchor and frame timing',()=>{const p=parseArtPack(pack());assert.equal(p.anchor.x,35.5);assert.equal(p.animations.idle.frames[1].ms,60)})
test('rejects remote/path traversal sheets and frames outside image',()=>{const p=pack();p.animations.idle.sheet='../idle.png';assert.throws(()=>parseArtPack(p));const s=parseArtPack(pack()).animations.idle;assert.throws(()=>checkSheet(pngHeader(52,49),[s]))})
test('ZIP can import a folder without executing other entries',()=>{const z=zipSync({'theme/pack.json':strToU8(JSON.stringify(pack())),'theme/idle.png':pngHeader(676,49),'theme/run.js':strToU8('throw Error("never executed")')});const p=decodeArtZip(z);assert.equal(p.pack.name,'Fixture');assert.deepEqual(Object.keys(p.sheets),['idle.png'])})
test('reject missing manifest and traversal path',()=>{assert.throws(()=>decodeArtZip(zipSync({'idle.png':pngHeader(52,49)})));assert.throws(()=>decodeArtZip(zipSync({'../pack.json':strToU8(JSON.stringify(pack()))})))})

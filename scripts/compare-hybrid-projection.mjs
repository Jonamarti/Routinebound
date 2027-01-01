// #38 H4h: compare the actual same-mode indexed workload against an
// unchanged revision. Fresh alternating processes, not a microbenchmark.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {cpus} from 'node:os';
import {summarizePairs} from './compare-minute.mjs';
const head=resolve(dirname(fileURLToPath(import.meta.url)),'..');
function run(args){
 const p=spawnSync(process.execPath,args,{encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});
 if(p.error)throw p.error;
 assert.equal(p.status,0,p.stderr||p.stdout);return JSON.parse(p.stdout);
}
function worker(root,npcs,repeats){
 return run(['--expose-gc',resolve(root,'scripts/compare-indexed-social.mjs'),'--worker','deferred',String(npcs),String(repeats)]);
}
function replay(root,npcs,days){
 const url=pathToFileURL(resolve(root,'scripts/compare-indexed-social.mjs')).href;
 return run(['--input-type=module','-e',
  'const m=await import('+JSON.stringify(url)+'); console.log(JSON.stringify(m.verifyIndexedSocialReplay('+JSON.stringify({npcs,days,deferQuietSleep:true})+')));']);
}
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const round=x=>Math.round(x*1000)/1000;
function resource(samples,read){
 const a=samples.map(p=>read(p.base)),b=samples.map(p=>read(p.head));
 assert(a.every(n=>Number.isFinite(n)&&n>0)&&b.every(n=>Number.isFinite(n)&&n>0));
 const ratios=a.map((n,i)=>b[i]/n);
 return {baseMedian:round(median(a)),headMedian:round(median(b)),ratioMedian:round(median(ratios)),
  ratioRange:[round(Math.min(...ratios)),round(Math.max(...ratios))]};
}
export function compareHybridProjection({base,npcs=100,pairs=5,repeats=3,days=7}){
 assert(typeof base==='string'&&base.length>0&&resolve(base)!==head);
 assert([4,10,25,50,100].includes(npcs));
 for(const [n,max] of [[pairs,9],[repeats,9],[days,7]])assert(Number.isSafeInteger(n)&&n>=1&&n<=max);
 const samples=[];
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'base-head':'head-base';let a,b;
  if(order==='base-head'){a=worker(base,npcs,repeats);b=worker(head,npcs,repeats);}
  else{b=worker(head,npcs,repeats);a=worker(base,npcs,repeats);}
  assert.equal(a.mode,'deferred');assert.equal(b.mode,'deferred');
  assert(a.memory.gcAvailable&&b.memory.gcAvailable);
  for(const k of ['fingerprint','saveBytes','stateBytes','skills','metrics','spatial'])
   assert.deepEqual(a[k],b[k],'Changed '+k);
  if(samples.length){
   for(const k of ['skills','metrics','spatial'])assert.deepEqual(a[k],samples[0].base[k]);
  }
  samples.push({base:a,head:b,order});
 }
 const paired={npcs,node:process.version,cpuModel:cpus()[0]?.model,...summarizePairs(samples),
  cpu:resource(samples,x=>x.cpuMs),peakRssKiB:resource(samples,x=>x.memory.peakRssKiB),
  postGcHeapUsedBytes:resource(samples,x=>x.memory.postGcHeapUsedBytes),
  metrics:samples[0].base.metrics,scope:'same experimental indexed NPC-only deferred mode; exact trace/learning/metrics, no production activation'};
 console.log('HYBRID_PROJECTION_PAIRED '+JSON.stringify(paired));
 const reference=replay(base,npcs,days),candidate=replay(head,npcs,days);
 assert.deepEqual(candidate,reference,'Changed canonical replay');
 console.log('HYBRID_PROJECTION_REPLAY '+JSON.stringify(candidate));
 return {paired,replay:candidate};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const options={},seen=new Set();
 for(const a of process.argv.slice(2)){
  const m=/^--(base|npcs|pairs|repeats|days)=(.+)$/.exec(a);
  assert(m,'Invalid projection comparison argument '+a);assert(!seen.has(m[1]));seen.add(m[1]);
  options[m[1]]=m[1]==='base'?resolve(m[2]):Number(m[2]);
 }
 compareHybridProjection(options);
}

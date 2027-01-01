// #38 M2c4: experimental microbenchmark only. No imports from the engine
// into this copier and no production use. The week is masked just as it is
// in the existing private detached-week draft path.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {cpus} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {benchmarkWorld,benchmarkAdvance} from './benchmark-minute.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';

const unsupported=Symbol('unsupported plain clone graph');
const scalar=value=>value===null||['undefined','string','number','boolean','bigint'].includes(typeof value);

// This candidate is deliberately limited to ordinary own enumerable data
// properties. Any nonordinary object, repeated reference, accessor,
// prototype-sensitive key or excessive graph falls back as a whole; never
// combine a partial candidate graph with a native clone. It is tested here
// on detached data, not offered as a public structuredClone replacement.
function guardedTree(value,seen,budget,depth=0){
 if(scalar(value))return value;
 if(typeof value!=='object'||depth>16||seen.has(value)||++budget.nodes>256)throw unsupported;
 const array=Array.isArray(value);
 if(Object.getPrototypeOf(value)!==(array?Array.prototype:Object.prototype))throw unsupported;
 if(array&&value.length>4096)throw unsupported;
 seen.add(value);
 const out=array?new Array(value.length):{};
 for(const key of Reflect.ownKeys(value)){
  if(array&&key==='length')continue;
  if(typeof key!=='string'||key==='__proto__'||Object.hasOwn(Object.prototype,key)||++budget.keys>4096)throw unsupported;
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!descriptor?.enumerable||!Object.hasOwn(descriptor,'value'))throw unsupported;
  out[key]=guardedTree(descriptor.value,seen,budget,depth+1);
 }
 return out;
}
export function cloneGuardedPlain(value,stats=null){
 try{
  const result=guardedTree(value,new Set(),{nodes:0,keys:0});
  if(stats)stats.plain=(stats.plain??0)+1;
  return result;
 }catch(error){
  if(error!==unsupported)throw error;
  if(stats)stats.native=(stats.native??0)+1;
  return structuredClone(value);
 }
}
// Optimistic upper bound: only used for the fixed, verified corpus below.
// Do NOT use on saves or live actor drafts. An actual production fast path
// would need to prove that every later engine mutation preserves eligibility.
function prequalifiedTree(value){
 if(value===null||typeof value!=='object')return value;
 const out=Array.isArray(value)?new Array(value.length):{};
 for(const key of Object.keys(value))out[key]=prequalifiedTree(value[key]);
 return out;
}
const defaultBoundaries=Object.freeze([0,360,435,555,705,855,1005,1110,1200,1305,1395]);
export function collectCloneCorpus({npcs=100,boundaries=defaultBoundaries}={}){
 assert([2,4,10,25,50,100].includes(npcs));
 assert(Array.isArray(boundaries)&&boundaries.length>0&&boundaries.length<=96);
 let previous=-1;
 for(const minute of boundaries){
  assert(Number.isSafeInteger(minute)&&minute>=0&&minute<1440&&minute>previous);
  previous=minute;
 }
 let world=benchmarkWorld({npcs,social:true,studentJobs:npcs>=25}),minute=0;
 const actors=[];
 for(const boundary of boundaries){
  if(boundary>minute)world=benchmarkAdvance(world,boundary-minute).state;
  minute=boundary;
  const ids=activePopulationIds(world.population);assert.equal(ids.length,npcs);
  for(const id of ids)actors.push(npcActor(world,id));
 }
 return actors;
}
const mask=actor=>({...actor,week:null});
const draft=(actor,copy)=>{const result=copy(mask(actor));result.week=actor.week;return result;};
const round=x=>Math.round(x*1000)/1000;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
function measure(actors,copy,iterations){
 let checksum=0;const start=performance.now();
 for(let i=0;i<iterations;i++)for(const actor of actors){
  const next=draft(actor,copy);
  checksum+=next.timeline.minute+next.needs.health+next.log.length;
 }
 return {elapsedMs:performance.now()-start,checksum};
}
function paired(actors,copy,pairs,iterations){
 // Equal warm-up, alternate order, compare the same in-memory corpus.
 const native=value=>structuredClone(value);
 measure(actors,native,2);measure(actors,copy,2);
 const samples=[];
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'native-candidate':'candidate-native';
  let base,head;
  if(i%2===0){base=measure(actors,native,iterations);head=measure(actors,copy,iterations);}
  else{head=measure(actors,copy,iterations);base=measure(actors,native,iterations);}
  assert.equal(base.checksum,head.checksum);
  assert(base.elapsedMs>0&&head.elapsedMs>0);
  samples.push({order,nativeMs:base.elapsedMs,candidateMs:head.elapsedMs,ratio:head.elapsedMs/base.elapsedMs});
 }
 const ratios=samples.map(s=>s.ratio);
 return {nativeMedianMs:round(median(samples.map(s=>s.nativeMs))),
  candidateMedianMs:round(median(samples.map(s=>s.candidateMs))),ratioMedian:round(median(ratios)),
  ratioRange:[round(Math.min(...ratios)),round(Math.max(...ratios))],
  samples:samples.map(s=>({...s,nativeMs:round(s.nativeMs),candidateMs:round(s.candidateMs),ratio:round(s.ratio)}))};
}
export function runNpcCloneLab({npcs=100,boundaries=defaultBoundaries,pairs=5,iterations=5}={}){
 assert(Number.isSafeInteger(pairs)&&pairs>=1&&pairs<=9);
 assert(Number.isSafeInteger(iterations)&&iterations>=1&&iterations<=20);
 const actors=collectCloneCorpus({npcs,boundaries}),stats={plain:0,native:0},activities={};
 // Verify exact candidate outputs and serialization order BEFORE timing.
 // The optimistic copier is only called on a corpus that passes the guard.
 for(const actor of actors){
  const input=mask(actor),native=structuredClone(input),guarded=cloneGuardedPlain(input,stats);
  assert.deepEqual(guarded,native);assert.equal(JSON.stringify(guarded),JSON.stringify(native));
  const id=actor.timeline.activity?.id??'idle';activities[id]=(activities[id]??0)+1;
 }
 const result={node:process.version,cpuModel:cpus()[0]?.model,npcs,boundaries,actors:actors.length,pairs,iterations,
  clonesPerSample:actors.length*iterations,activities,eligible:stats.plain,fallback:stats.native,
  method:'same process, alternating order, masked non-week actor graph plus reattach; informational only',
  guarded:paired(actors,cloneGuardedPlain,pairs,iterations)};
 if(stats.native===0){
  for(const actor of actors){
   const native=draft(actor,structuredClone),candidate=draft(actor,prequalifiedTree);
   assert.deepEqual(candidate,native);assert.equal(JSON.stringify(candidate),JSON.stringify(native));assert.equal(candidate.week,actor.week);
  }
  result.prequalified=paired(actors,prequalifiedTree,pairs,iterations);
 }
 return result;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const options={};
 for(const arg of process.argv.slice(2)){
  const m=/^--(npcs|pairs|iterations)=(\d+)$/.exec(arg);
  assert(m,'Usage: benchmark-npc-clone.mjs [--npcs=100] [--pairs=5] [--iterations=5]');
  options[m[1]]=Number(m[2]);
 }
 console.log('CLONE_LAB '+JSON.stringify(runNpcCloneLab(options)));
}

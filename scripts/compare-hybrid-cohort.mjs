// #38 H3d: same-commit paired independent cohort comparison.
// Actual reduced learning, continuity and transitions; scripted plans,
// not integrated spatial perception or shared social encounters.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {benchmarkWorld} from './benchmark-minute.mjs';
import {detailedFixture} from './compare-compact-routine.mjs';
import {summarizePairs} from './compare-minute.mjs';
import {hybridDetailPlan} from '../web/application/hybrid-detail-policy.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {skillKeys} from '../web/domain/learning.mjs';

const script=fileURLToPath(import.meta.url),windowMinutes=360;
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const validateCohort=n=>assert([4,10,25,50,100].includes(n),'Unsupported mixed cohort');
const round=n=>Math.round(n*1000)/1000;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const digest=raw=>createHash('sha256').update(raw).digest('hex');
function sorted(value){
 if(Array.isArray(value))return value.map(sorted);
 if(value!==null&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])]));
 return value;
}
const encode=value=>JSON.stringify(sorted(value));
const withoutApproximation=({skills,memory,...rest})=>rest;
function fixture(npcs){
 validateCohort(npcs);const actors=detailedFixture(npcs);
 for(let i=0;i<actors.length;i++)for(let j=0;j<skillKeys.length;j++){
  const k=skillKeys[j],s=actors[i].state;
  s.skills[k]=(i*37+j*19)%101;
  s.memory[k]=Math.min(100,s.skills[k]+(i*13+j*23)%40);
  s.idle[k]=(i*199+j*4319)%12000;
 }
 const world=benchmarkWorld({npcs,studentJobs:npcs>=25,social:false});
 const fixed=new Set(hybridDetailPlan(world).lod1),ids=actors.map(a=>a.id),background=ids.filter(id=>!fixed.has(id));
 assert(fixed.size>0&&background.length>=2);
 return {actors,ids,fixed,background};
}
function labFor(f){
 const lab=createHybridTransitionLab({learningMode:'reduced'});
 for(const {id,state} of f.actors)lab.register(id,state);
 return lab;
}
function detailPlan(f,mode,minute,index){
 const plan={minute,lod0:['p'],lod1:[],lod2:[],lod3:[],lod4:[]};
 if(mode==='detailed'){plan.lod1=[...f.ids];return plan;}
 // Real initial classification. Subsequent controlled dependency changes.
 const count=Math.min(6,Math.max(1,Math.floor(f.background.length/4)));
 const temporary=new Set(),known=new Set();
 if(index>0){
  for(let i=0;i<count;i++)temporary.add(f.background[((index-1)*count+i)%f.background.length]);
  for(let i=0;i<Math.min(8,f.background.length-count-1);i++)known.add(f.background[(index*count+i)%f.background.length]);
 }
 for(const id of f.ids){
  const lod=f.fixed.has(id)||temporary.has(id)?1:known.has(id)?2:3;
  plan['lod'+lod].push(id);
 }
 return plan;
}
const totals=()=>({actorMinutes:0,detailedActorMinutes:0,compactActorMinutes:0,frontierDispatches:0,practiceBlocks:0,promotions:0,demotions:0,compactRelabels:0,windows:0});
function addWindow(total,applied,advanced){
 assert.equal(applied.blocked.length,0,'Unexpected blocked detail transition');
 const {detailedCount,compactCount}=advanced.metrics;
 total.windows++;total.actorMinutes+=(detailedCount+compactCount)*windowMinutes;
 total.detailedActorMinutes+=detailedCount*windowMinutes;total.compactActorMinutes+=compactCount*windowMinutes;
 total.frontierDispatches+=advanced.metrics.frontierDispatches;total.practiceBlocks+=advanced.metrics.learning.blocks;
 for(const {from,to} of applied.transitions){
  if(to===1)total.promotions++;
  else if(from===1)total.demotions++;
  else total.compactRelabels++;
 }
}
function snapshot(lab,ids){
 const common=[],learning=[];
 for(const id of ids){
  const a=lab.readActor(id);
  common.push({id,state:withoutApproximation(a)});
  learning.push({id,skills:a.skills,memory:a.memory,idle:a.idle});
 }
 return {common,learning};
}
function compareLearning(a,b){
 assert.equal(a.length,b.length);
 let maxSkillError=0,maxMemoryError=0,skillSum=0,memorySum=0,samples=0;
 for(let i=0;i<a.length;i++){
  assert.equal(a[i].id,b[i].id);assert.deepEqual(a[i].idle,b[i].idle,'Idle mismatch: '+a[i].id);
  for(const k of skillKeys){
   const se=Math.abs(a[i].skills[k]-b[i].skills[k]),me=Math.abs(a[i].memory[k]-b[i].memory[k]);
   assert(Number.isFinite(se)&&Number.isFinite(me));
   maxSkillError=Math.max(maxSkillError,se);maxMemoryError=Math.max(maxMemoryError,me);
   skillSum+=se;memorySum+=me;samples++;
  }
 }
 assert(maxSkillError<=.5&&maxMemoryError<=.5,'Mixed learning outside provisional .5-point budget');
 return {samples,maxSkillError,maxMemoryError,meanSkillError:skillSum/samples,meanMemoryError:memorySum/samples};
}
function onePass(f,mode){
 const lab=labFor(f),metrics=totals(),trace=createHash('sha256');
 let wall=0,cpuMs=0,reportBytes=0;
 for(let index=0;index<4;index++){
  const from=index*windowMinutes,until=from+windowMinutes,plan=detailPlan(f,mode,from,index);
  const cpu=process.cpuUsage(),start=performance.now();
  const applied=lab.applyDetailPlan(plan),advanced=lab.advanceHybrid(until);
  wall+=performance.now()-start;
  const spent=process.cpuUsage(cpu);cpuMs+=(spent.user+spent.system)/1000;
  addWindow(metrics,applied,advanced);const raw=encode(advanced.reports);
  trace.update(raw);reportBytes+=Buffer.byteLength(raw);assert.equal(advanced.minute,until);
 }
 const observed=snapshot(lab,f.ids),common=encode(observed.common);trace.update(common);
 assert.equal(metrics.actorMinutes,f.ids.length*1440);
 if(mode==='mixed')assert(metrics.promotions>0&&metrics.demotions>0&&metrics.compactActorMinutes>0&&metrics.detailedActorMinutes>0);
 return {lab,metrics,advanceMs:wall,cpuMs,fingerprint:trace.digest('hex'),saveBytes:reportBytes+Buffer.byteLength(common),
  stateBytes:Buffer.byteLength(JSON.stringify(lab.inspectRepresentations())),learning:observed.learning};
}
function worker({mode,npcs,repeats}){
 validateCohort(npcs);assert(['detailed','mixed'].includes(mode)&&integer(repeats,1,9));
 let f=fixture(npcs);const inputHash=digest(encode(f.actors));
 let warm=onePass(f,mode);
 const expected={fingerprint:warm.fingerprint,saveBytes:warm.saveBytes,stateBytes:warm.stateBytes,learning:warm.learning,metrics:warm.metrics};
 warm=null;if(globalThis.gc)globalThis.gc();
 const times=[],cpuTimes=[];let last=null;
 for(let i=0;i<repeats;i++){
  last=null;const r=onePass(f,mode);
  times.push(r.advanceMs);cpuTimes.push(r.cpuMs);
  for(const k of Object.keys(expected))assert.deepEqual(r[k],expected[k]);
  assert.equal(digest(encode(f.actors)),inputHash);last=r;
 }
 f=null;if(globalThis.gc)globalThis.gc();
 const mem=process.memoryUsage(),memory={peakRssKiB:process.resourceUsage().maxRSS,postGcRssBytes:mem.rss,
  postGcHeapUsedBytes:mem.heapUsed,gcAvailable:typeof globalThis.gc==='function'};
 assert.equal(last.lab.size,npcs);
 return {mode,npcs,actors:npcs,minutes:1440,repeats,...expected,advanceMs:round(median(times)),cpuMs:round(median(cpuTimes)),memory};
}
function child(mode,npcs,repeats){
 const r=spawnSync(process.execPath,['--expose-gc',script,'--worker',mode,String(npcs),String(repeats)],
  {encoding:'utf8',timeout:120_000,maxBuffer:2*1024*1024});
 if(r.error)throw r.error;assert.equal(r.status,0,r.stderr||r.stdout);return JSON.parse(r.stdout);
}
function ratios(samples,read){
 const base=samples.map(p=>read(p.base)),head=samples.map(p=>read(p.head));
 assert(base.every(n=>Number.isFinite(n)&&n>0)&&head.every(n=>Number.isFinite(n)&&n>0));
 const r=base.map((n,i)=>head[i]/n);
 return {detailedMedian:round(median(base)),mixedMedian:round(median(head)),ratioMedian:round(median(r)),
  ratioRange:[round(Math.min(...r)),round(Math.max(...r))]};
}
export function compareHybridCohort({npcs=100,pairs=5,repeats=3}={}){
 validateCohort(npcs);assert(integer(pairs,1,9)&&integer(repeats,1,9));
 const samples=[],learningErrors=[];
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'base-head':'head-base';let base,head;
  if(order==='base-head'){base=child('detailed',npcs,repeats);head=child('mixed',npcs,repeats);}
  else{head=child('mixed',npcs,repeats);base=child('detailed',npcs,repeats);}
  assert.equal(base.mode,'detailed');assert.equal(head.mode,'mixed');assert.equal(base.npcs,npcs);assert.equal(head.npcs,npcs);
  assert(base.memory.gcAvailable&&head.memory.gcAvailable);assert.equal(base.metrics.compactActorMinutes,0);
  assert.equal(base.metrics.actorMinutes,head.metrics.actorMinutes);
  learningErrors.push(compareLearning(base.learning,head.learning));
  if(samples.length){
   assert.deepEqual(base.learning,samples[0].base.learning);assert.deepEqual(head.learning,samples[0].head.learning);
   assert.deepEqual(head.metrics,samples[0].head.metrics);
   assert.equal(base.stateBytes,samples[0].base.stateBytes);assert.equal(head.stateBytes,samples[0].head.stateBytes);
  }
  samples.push({base,head,order});
 }
 const {saveBytes:commonProjectionBytes,...paired}=summarizePairs(samples);
 return {npcs,minutes:1440,repeats,...paired,commonProjectionBytes,node:process.version,cpuModel:cpus()[0]?.model,
  cpuMs:ratios(samples,r=>r.cpuMs),peakRssKiB:ratios(samples,r=>r.memory.peakRssKiB),
  postGcRssBytes:ratios(samples,r=>r.memory.postGcRssBytes),postGcHeapUsedBytes:ratios(samples,r=>r.memory.postGcHeapUsedBytes),
  representationBytes:ratios(samples,r=>r.stateBytes),detailedMetrics:samples[0].base.metrics,mixedMetrics:samples[0].head.metrics,
  learningErrors:learningErrors[0],scope:'independent synchronized cohort; actual learning, capsules and transitions; scripted plans, no shared world or social matching',
  resourceScope:'whole fresh worker; final actual representation live; diagnostic representation JSON is not a game save'};
}
export function verifyHybridCohortReplay({npcs=100,days=7}={}){
 validateCohort(npcs);assert(integer(days,1,28));
 const f=fixture(npcs),detailed=labFor(f),mixed=labFor(f),metrics=totals(),checkpoints=[],trace=createHash('sha256');
 let maxSkillError=0,maxMemoryError=0,samples=0;
 for(let index=0;index<days*4;index++){
  const from=index*windowMinutes,until=from+windowMinutes;
  detailed.applyDetailPlan(detailPlan(f,'detailed',from,index));
  const applied=mixed.applyDetailPlan(detailPlan(f,'mixed',from,index));
  const a=detailed.advanceHybrid(until),b=mixed.advanceHybrid(until);addWindow(metrics,applied,b);
  assert.deepEqual(b.reports,a.reports,'Mixed resource report mismatch at '+until);
  const pa=snapshot(detailed,f.ids),pb=snapshot(mixed,f.ids);
  for(let i=0;i<npcs;i++)assert.deepEqual(pb.common[i],pa.common[i],'Mixed nonlearning mismatch '+f.ids[i]+' at '+until);
  const error=compareLearning(pa.learning,pb.learning);
  maxSkillError=Math.max(maxSkillError,error.maxSkillError);maxMemoryError=Math.max(maxMemoryError,error.maxMemoryError);samples+=error.samples;
  const fingerprint=digest(encode([pb.common,b.reports]));trace.update(fingerprint);
  checkpoints.push({minute:until,fingerprint,...error,detailed:b.metrics.detailedCount,compact:b.metrics.compactCount});
 }
 assert.equal(metrics.actorMinutes,npcs*days*1440);assert(metrics.promotions>0&&metrics.demotions>0);
 return {npcs,days,...metrics,samples,maxSkillError,maxMemoryError,traceFingerprint:trace.digest('hex'),checkpoints,
  scope:'independent mixed cohort; scripted transitions every six hours; exact nonlearning and idle, bounded observed learning error; no production save'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const argv=process.argv.slice(2);
 if(argv[0]==='--worker'){
  assert.equal(argv.length,4);console.log(JSON.stringify(worker({mode:argv[1],npcs:Number(argv[2]),repeats:Number(argv[3])})));
 }else{
  const o={npcs:100,pairs:5,repeats:3,days:7},seen=new Set();
  for(const a of argv){
   const m=/^--(npcs|pairs|repeats|days)=(\d+)$/.exec(a);
   assert(m,'Invalid mixed cohort argument '+a);assert(!seen.has(m[1]));seen.add(m[1]);o[m[1]]=Number(m[2]);
  }
  console.log('HYBRID_MIXED_PAIRED '+JSON.stringify(compareHybridCohort(o)));
  console.log('HYBRID_MIXED_REPLAY '+JSON.stringify(verifyHybridCohortReplay(o)));
 }
}

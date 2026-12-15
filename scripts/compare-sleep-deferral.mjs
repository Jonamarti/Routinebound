// #38 M3b1: same-commit opt-in comparison and exact multiweek replay.
// Default compare-minute measures the ordinary path only; this deliberately
// calls the experimental transaction entry. Timings are informational.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {benchmarkWorld} from './benchmark-minute.mjs';
import {summarizePairs} from './compare-minute.mjs';
import {executeMinuteCommand,measureNpcExecution,measureNpcSleepDeferral,loadMinuteGame} from '../web/application/minute-engine.mjs';

const script=fileURLToPath(import.meta.url);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const round=n=>Math.round(n*1000)/1000;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const command=minutes=>({type:'routine.advance',minutes});
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const validateFixture=npcs=>assert([2,4,10,25,50,100].includes(npcs),'Unsupported integrated NPC cohort');
const fixture=npcs=>benchmarkWorld({npcs,social:true,studentJobs:npcs>=25});
function checkResult(initial,r,minutes){
 assert(r.ok,r.code+': '+r.error);
 assert.equal(r.elapsed,minutes);
 assert.equal(r.state.timeline.minute,initial.timeline.minute+minutes);
}
function checkDeferral(m){
 assert.equal(m.fallbackCommands,0,'Speculation fell back to the ordinary command');
 assert.equal(m.enabled,true,'Experiment was not enabled');
 assert.equal(m.starts,m.batches+m.flushes,'Unmaterialized sleep anchor');
 assert.equal(m.populationRequests-m.actualActorCalls,m.batches,'Actor call conservation');
}
function sampleResource(){
 if(globalThis.gc)globalThis.gc();
 const m=process.memoryUsage();
 return {peakRssKiB:process.resourceUsage().maxRSS,postGcRssBytes:m.rss,postGcHeapUsedBytes:m.heapUsed,gcAvailable:typeof globalThis.gc==='function'};
}
// One fresh process per mode/sample. Time only the public command, not
// fixture setup, fingerprints, reload, explicit GC or baseline diagnostics.
function worker({mode,npcs,minutes,repeats}){
 validateFixture(npcs);
 assert(['ordinary','deferred'].includes(mode));
 assert(integer(minutes,60,10080)&&integer(repeats,1,9));
 const initial=fixture(npcs),inputHash=digest(initial),cmd=command(minutes);
 const execute=mode==='ordinary'?()=>({result:executeMinuteCommand(initial,cmd)}):()=>measureNpcSleepDeferral(initial,cmd);
 const warm=execute();
 checkResult(initial,warm.result,minutes);
 if(mode==='deferred')checkDeferral(warm.metrics);
 const fingerprint=digest(warm.result),save=JSON.stringify(warm.result.state);
 assert.deepEqual(loadMinuteGame(save),warm.result.state);
 if(globalThis.gc)globalThis.gc();
 const times=[],cpuTimes=[];
 for(let i=0;i<repeats;i++){
  const cpu=process.cpuUsage(),start=performance.now(),sample=execute();
  times.push(performance.now()-start);
  const spent=process.cpuUsage(cpu);cpuTimes.push((spent.user+spent.system)/1000);
  checkResult(initial,sample.result,minutes);
  assert.equal(digest(sample.result),fingerprint);
  assert.equal(digest(initial),inputHash);
  if(mode==='deferred'){checkDeferral(sample.metrics);assert.deepEqual(sample.metrics,warm.metrics);}
 }
 const memory=sampleResource();
 let calls;
 if(mode==='ordinary'){
  // Outside timing/resource sample, measure the exact ordinary dispatch
  // count. Never time the instrumented baseline against an uninstrumented
  // candidate or silently assume all commands make one dispatch per slice.
  const measured=measureNpcExecution(initial,cmd);
  assert.equal(digest(measured.result),fingerprint);
  calls={populationRequests:measured.metrics.npcDispatches,actualActorCalls:measured.metrics.npcDispatches};
 }else calls=warm.metrics;
 return {mode,npcs,actors:npcs+1,minutes,repeats,fingerprint,saveBytes:Buffer.byteLength(save),
  advanceMs:round(median(times)),advanceMinMs:round(Math.min(...times)),advanceMaxMs:round(Math.max(...times)),
  cpuMs:round(median(cpuTimes)),memory,calls};
}
function child(mode,npcs,minutes,repeats){
 const r=spawnSync(process.execPath,['--expose-gc',script,'--worker',mode,String(npcs),String(minutes),String(repeats)],
  {encoding:'utf8',timeout:120_000,maxBuffer:2*1024*1024});
 if(r.error)throw r.error;
 assert.equal(r.status,0,r.stderr||r.stdout);
 return JSON.parse(r.stdout);
}
function resources(pairs,key){
 const base=pairs.map(p=>p.base.memory[key]),head=pairs.map(p=>p.head.memory[key]);
 assert(base.every(n=>Number.isFinite(n)&&n>0)&&head.every(n=>Number.isFinite(n)&&n>0));
 const ratios=base.map((n,i)=>head[i]/n);
 return {ordinaryMedian:round(median(base)),deferredMedian:round(median(head)),
  ratioMedian:round(median(ratios)),ratioRange:[round(Math.min(...ratios)),round(Math.max(...ratios))]};
}
export function compareSleepDeferral({npcs=100,minutes=1440,pairs=5,repeats=3}={}){
 validateFixture(npcs);
 assert(integer(minutes,60,10080)&&integer(pairs,1,9)&&integer(repeats,1,9));
 const samples=[];
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'base-head':'head-base';
  let base,head;
  if(order==='base-head'){base=child('ordinary',npcs,minutes,repeats);head=child('deferred',npcs,minutes,repeats);}
  else{head=child('deferred',npcs,minutes,repeats);base=child('ordinary',npcs,minutes,repeats);}
  assert.equal(base.mode,'ordinary');assert.equal(head.mode,'deferred');
  assert.equal(base.npcs,npcs);assert.equal(head.npcs,npcs);
  assert.equal(base.repeats,repeats);assert.equal(head.repeats,repeats);
  assert.equal(base.calls.actualActorCalls,head.calls.populationRequests);
  checkDeferral(head.calls);
  assert(base.memory.gcAvailable&&head.memory.gcAvailable);
  if(samples.length){
   assert.deepEqual(base.calls,samples[0].base.calls);
   assert.deepEqual(head.calls,samples[0].head.calls);
  }
  samples.push({base,head,order});
 }
 const first=samples[0],ordinary=first.base.calls.actualActorCalls,deferred=first.head.calls.actualActorCalls;
 assert(ordinary>0&&deferred>0&&ordinary>=deferred);
 if(npcs===100&&minutes===1440)assert(deferred<ordinary,'100-NPC experiment avoided no calls');
 const cpuRatios=samples.map(p=>p.head.cpuMs/p.base.cpuMs);
 assert(cpuRatios.every(n=>Number.isFinite(n)&&n>0));
 return {npcs,minutes,repeats,method:'same commit; alternating fresh processes; equal warm-up; exact full result digests; diagnostic candidate counters included',
  cpuModel:cpus()[0]?.model,node:process.version,...summarizePairs(samples),
  ordinaryActorCalls:ordinary,deferredActorCalls:deferred,avoidedActorCalls:ordinary-deferred,
  avoidedFraction:(ordinary-deferred)/ordinary,deferral:first.head.calls,
  cpuRatioMedian:round(median(cpuRatios)),cpuRatioRange:[round(Math.min(...cpuRatios)),round(Math.max(...cpuRatios))],
  peakRssKiB:resources(samples,'peakRssKiB'),postGcRssBytes:resources(samples,'postGcRssBytes'),
  postGcHeapUsedBytes:resources(samples,'postGcHeapUsedBytes'),
  resourceScope:'whole worker including fixture, warm-up, repeats and verification; no hard memory/performance assertion'};
}
// A different check from the usual 28-day soak: explicitly opt into the
// runtime experiment at each public day boundary, compare every report and
// canonical save to the ordinary engine, and reload both independent worlds.
// No shared/cached scope can survive a day or become part of the save.
export function verifySleepDeferralReplay({npcs=100,days=28}={}){
 validateFixture(npcs);assert(integer(days,1,28));
 let ordinary=fixture(npcs),deferred=loadMinuteGame(JSON.stringify(ordinary));
 const checkpoints=[],trace=createHash('sha256');
 const totals={populationRequests:0,actualActorCalls:0,starts:0,batches:0,flushes:0,fallbackCommands:0,peakPending:0};
 for(let day=1;day<=days;day++){
  const initialHash=digest(deferred),before=digest(ordinary),cmd=command(1440);
  const a=executeMinuteCommand(ordinary,cmd),{result:b,metrics:m}=measureNpcSleepDeferral(deferred,cmd);
  checkResult(ordinary,a,1440);checkResult(deferred,b,1440);checkDeferral(m);
  assert.equal(digest(ordinary),before);assert.equal(digest(deferred),initialHash);
  assert.equal(JSON.stringify(b),JSON.stringify(a),'Full result differs on day '+day);
  assert.deepEqual(b,a);
  for(const key of ['populationRequests','actualActorCalls','starts','batches','flushes','fallbackCommands'])totals[key]+=m[key];
  totals.peakPending=Math.max(totals.peakPending,m.peakPending);
  const hash=digest(a);trace.update(hash);
  ordinary=loadMinuteGame(JSON.stringify(a.state));deferred=loadMinuteGame(JSON.stringify(b.state));
  assert.deepEqual(deferred,ordinary);
  checkpoints.push({day,minute:ordinary.timeline.minute,saveBytes:Buffer.byteLength(JSON.stringify(ordinary)),fingerprint:hash,
   avoidedCalls:m.batches,requests:m.populationRequests,actualCalls:m.actualActorCalls});
 }
 assert.equal(totals.populationRequests-totals.actualActorCalls,totals.batches);
 assert.equal(totals.starts,totals.batches+totals.flushes);
 if(npcs===100)assert(totals.batches>0);
 return {npcs,days,minutes:days*1440,...totals,avoidedFraction:totals.batches/totals.populationRequests,
  stateFingerprint:digest(ordinary),traceFingerprint:trace.digest('hex'),checkpoints};
}
function options(argv){
 const o={npcs:100,minutes:1440,pairs:5,repeats:3,days:28},seen=new Set();
 for(const a of argv){
  const m=/^--(npcs|minutes|pairs|repeats|days)=(\d+)$/.exec(a);
  assert(m,'Invalid sleep comparison argument: '+a);
  assert(!seen.has(m[1]),'Duplicate argument: '+m[1]);seen.add(m[1]);o[m[1]]=Number(m[2]);
 }
 return o;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const argv=process.argv.slice(2);
 if(argv[0]==='--worker'){
  assert.equal(argv.length,5);
  console.log(JSON.stringify(worker({mode:argv[1],npcs:Number(argv[2]),minutes:Number(argv[3]),repeats:Number(argv[4])})));
 }else{
  const o=options(argv);
  console.log('SLEEP_DEFERRAL_PAIRED '+JSON.stringify(compareSleepDeferral(o)));
  console.log('SLEEP_DEFERRAL_REPLAY '+JSON.stringify(verifySleepDeferralReplay(o)));
 }
}

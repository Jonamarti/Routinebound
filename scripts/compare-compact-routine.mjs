// #38 H2c: same-commit independent pedestrian kernel comparison.
// These are real resident identities/agendas but NOT an integrated city:
// no player, shared encounters, admission, promotion or mixed-world scan.
// Compare only the documented retained state and conservation totals.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {benchmarkWorld} from './benchmark-minute.mjs';
import {summarizePairs} from './compare-minute.mjs';
import {executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
import {createCompactAgendaPool,compactAgendaAlphabet} from '../web/application/compact-agenda.mjs';
import {compactRoutineResident,compactRoutinePosition,advanceCompactRoutines} from '../web/application/compact-routine.mjs';

const script=fileURLToPath(import.meta.url),catalog=minuteActivities,durations=minuteDurations;
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const validateCohort=npcs=>assert([2,4,10,25,50,100].includes(npcs),'Unsupported integrated resident fixture');
const siteKeys=['residenceUnit','workplace','studyPlace','socialPlace','trainingPlace'];
const round=n=>Math.round(n*1000)/1000;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const digest=raw=>createHash('sha256').update(raw).digest('hex');
// Object insertion order is not part of this reduced report contract;
// array order (including a physical route and stable resident order) is.
function sorted(value){
 if(Array.isArray(value))return value.map(sorted);
 if(value!==null&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])]));
 return value;
}
const encode=value=>JSON.stringify(sorted(value));
const ledger=entries=>{
 const totals={};
 for(const e of entries)totals[e.reason]=(BigInt(totals[e.reason]??'0')+BigInt(e.deltaCents)).toString();
 return totals;
};
export function detailedFixture(npcs){
 validateCohort(npcs);
 const world=benchmarkWorld({npcs,studentJobs:npcs>=25,social:false});
 return activePopulationIds(world.population).map(id=>({id,state:{...npcActor(world,id),automaticHydration:true}}));
}
export function compactFixture(actors){
 const pool=createCompactAgendaPool(durations);
 const residents=actors.map(({id,state})=>{
  const r=compactRoutineResident(id,state,pool,catalog);assert(r,'Unsupported fixture '+id);return r;
 });
 return {pool,residents};
}
function detailedStep(actors,minutes){
 return actors.map(({id,state})=>{
  const r=executeMinuteCommand(state,{type:'routine.advance',minutes});
  assert(r.ok,id+': '+r.code+': '+r.error);
  assert.equal(r.elapsed,minutes);
  assert.equal(r.state.timeline.minute,state.timeline.minute+minutes);
  return {id,result:r};
 });
}
const compactStep=(input,minutes)=>advanceCompactRoutines(input.residents,input.pool,catalog,durations,input.residents[0].minute+minutes);
const detailedState=results=>results.map(({id,result})=>({id,state:result.state}));
function detailedProjection(results){
 return results.map(({id,result:r})=>{
  const s=r.state;
  return {id,minute:s.timeline.minute,activity:s.timeline.activity,place:s.place,
   position:s.mobility.position,currentPosition:currentWalkingPosition(s),servedSlot:s.servedSlot,
   week:s.week,sites:Object.fromEntries(siteKeys.filter(k=>Object.hasOwn(s,k)).map(k=>[k,s[k]])),
   needs:s.needs,moneyCents:s.moneyCents,payrollRemainder:s.payrollRemainder,
   report:{elapsed:r.elapsed,paid:r.paid,walkedMeters:r.travelMeters.walk,automaticWaterMinutes:r.automaticWaterMinutes??0,
    agendaDecisions:r.decisions.length,activityMinutes:r.activityMinutes,ledger:ledger(r.receipts)}};
 });
}
function compactProjection(out,pool){
 return out.residents.map(({agendaId,...r})=>({...r,week:pool.template(agendaId).week,
  currentPosition:compactRoutinePosition(r),report:out.reports[r.id]}));
}
// Experimental checkpoint only. Keep the actual shared run templates,
// including the original keys, in the payload. This is not a game save.
export function encodeCompactCheckpoint({pool,residents}){
 return JSON.stringify({version:2,...pool.encodedSnapshot(),residents});
}
export function decodeCompactCheckpoint(raw){
 const value=JSON.parse(raw);
 assert(value&&[1,2].includes(value.version)&&Array.isArray(value.templates)&&Array.isArray(value.residents)&&value.residents.length>0,'Invalid laboratory checkpoint');
 const pool=createCompactAgendaPool(durations);
 const activities=pool.encodedSnapshot().activities;
 if(value.version===2)assert.deepEqual(value.activities,activities,'Unknown agenda codebook');
 for(const template of value.templates){
  const {id}=template,week=Array.from({length:7},()=>Array(24));
  if(value.version===2){
   const {slots}=template;
   assert.equal(typeof slots,'string');assert.equal(slots.length,168,'Invalid encoded week length');
   for(let i=0;i<slots.length;i++){
    const code=compactAgendaAlphabet.indexOf(slots[i]);
    assert(code>=0&&code<activities.length,'Unknown agenda activity code');
    week[Math.floor(i/24)][i%24]=activities[code];
   }
  }else{
   // Read old laboratory run snapshots for reproducibility. New writes
   // use version 2; neither version is a production game save.
   const {runs}=template,cursor=Array(7).fill(0);
   assert(Array.isArray(runs)&&runs.length>0);
   for(const {day,fromHour,toHour,activity} of runs){
    assert(integer(day,0,6)&&integer(fromHour,0,23)&&integer(toHour,1,24)&&toHour>fromHour);
    assert.equal(fromHour,cursor[day],'Noncontiguous template run');
    assert(Object.hasOwn(durations,activity),'Unknown template activity');
    week[day].fill(activity,fromHour,toHour);cursor[day]=toHour;
   }
   assert(cursor.every(n=>n===24),'Incomplete template');
  }
  assert.equal(pool.intern(week),id,'Template key or duplicate mismatch');
 }
 assert.equal(pool.size,value.templates.length);
 const ids=new Set(),minute=value.residents[0].minute;
 for(const r of value.residents){
  assert.equal(r.minute,minute);assert(!ids.has(r.id));ids.add(r.id);pool.template(r.agendaId);
 }
 // Structural, money, route and need validation uses the real kernel's
 // zero-minute transaction. A reload must not plan or consume time.
 const verified=advanceCompactRoutines(value.residents,pool,catalog,durations,minute);
 assert.deepEqual(verified.residents,value.residents);
 assert.equal(verified.metrics.frontierDispatches,0);
 return {pool,residents:verified.residents};
}
function detailedCheckpoint(actors){
 return actors.map(({id,state})=>({id,state:loadMinuteGame(JSON.stringify(state))}));
}
function fixture(mode,npcs){
 const actors=detailedFixture(npcs);
 return mode==='detailed'?actors:compactFixture(actors);
}
const checkpoint=(mode,s)=>mode==='detailed'?JSON.stringify(s):encodeCompactCheckpoint(s);
const step=(mode,s,minutes)=>mode==='detailed'?detailedStep(s,minutes):compactStep(s,minutes);
const outputState=(mode,s,r)=>mode==='detailed'?detailedState(r):{pool:s.pool,residents:r.residents};
const projection=(mode,s,r)=>mode==='detailed'?detailedProjection(r):compactProjection(r,s.pool);
function resource(){
 if(globalThis.gc)globalThis.gc();
 const m=process.memoryUsage();
 return {peakRssKiB:process.resourceUsage().maxRSS,postGcRssBytes:m.rss,
  postGcHeapUsedBytes:m.heapUsed,gcAvailable:typeof globalThis.gc==='function'};
}
// Worker owns one representation only after fixture preparation. Equal
// warm-up and measured repeats; do not time the projection/hash/checkpoint
// verification. Release inputs and reports before the final GC reading;
// the actual output state (and compact pool) is still strongly reachable.
function worker({mode,npcs,minutes,repeats}){
 validateCohort(npcs);assert(['detailed','compact'].includes(mode));
 assert(integer(minutes,60,10080)&&integer(repeats,1,9));
 let input=fixture(mode,npcs);
 const inputHash=digest(checkpoint(mode,input));
 let warm=step(mode,input,minutes);
 const expected=encode(projection(mode,input,warm)),fingerprint=digest(expected);
 const projectedBytes=Buffer.byteLength(expected);
 let state=outputState(mode,input,warm);
 const stateHash=digest(checkpoint(mode,state));
 const stateBytes=Buffer.byteLength(checkpoint(mode,state));
 let metrics=mode==='compact'?warm.metrics:null;
 const receiptRows=mode==='detailed'?warm.reduce((n,x)=>n+x.result.receipts.length,0):null;
 const ledgerRows=mode==='compact'?Object.values(warm.reports).reduce((n,r)=>n+Object.keys(r.ledger).length,0):null;
 const agendaTemplates=mode==='compact'?state.pool.size:null;
 const templateRuns=mode==='compact'?state.pool.snapshot().reduce((n,t)=>n+t.runs.length,0):null;
 // Verify a roundtrip before timed samples; the warm output is released.
 if(mode==='compact')assert.equal(encodeCompactCheckpoint(decodeCompactCheckpoint(checkpoint(mode,state))),checkpoint(mode,state));
 else assert.deepEqual(detailedCheckpoint(state),state);
 warm=null;state=null;if(globalThis.gc)globalThis.gc();
 const times=[],cpuTimes=[];
 for(let i=0;i<repeats;i++){
  const cpu=process.cpuUsage(),start=performance.now();
  let r=step(mode,input,minutes);
  times.push(performance.now()-start);
  const spent=process.cpuUsage(cpu);cpuTimes.push((spent.user+spent.system)/1000);
  assert.equal(digest(encode(projection(mode,input,r))),fingerprint);
  assert.equal(digest(checkpoint(mode,input)),inputHash);
  state=outputState(mode,input,r);assert.equal(digest(checkpoint(mode,state)),stateHash);
  if(mode==='compact')assert.deepEqual(r.metrics,metrics);
  r=null;
 }
 input=null;
 const memory=resource();
 assert.equal(digest(checkpoint(mode,state)),stateHash); // output remains live at memory sample
 return {mode,npcs,actors:npcs,minutes,repeats,fingerprint,saveBytes:projectedBytes,stateBytes,
  advanceMs:round(median(times)),advanceMinMs:round(Math.min(...times)),advanceMaxMs:round(Math.max(...times)),
  cpuMs:round(median(cpuTimes)),memory,metrics,receiptRows,ledgerRows,agendaTemplates,templateRuns};
}
function child(mode,npcs,minutes,repeats){
 const r=spawnSync(process.execPath,['--expose-gc',script,'--worker',mode,String(npcs),String(minutes),String(repeats)],
  {encoding:'utf8',timeout:120_000,maxBuffer:2*1024*1024});
 if(r.error)throw r.error;assert.equal(r.status,0,r.stderr||r.stdout);return JSON.parse(r.stdout);
}
function ratios(samples,read){
 const base=samples.map(p=>read(p.base)),head=samples.map(p=>read(p.head));
 assert(base.every(n=>Number.isFinite(n)&&n>0)&&head.every(n=>Number.isFinite(n)&&n>0));
 const r=base.map((n,i)=>head[i]/n);
 return {detailedMedian:round(median(base)),compactMedian:round(median(head)),ratioMedian:round(median(r)),
  ratioRange:[round(Math.min(...r)),round(Math.max(...r))]};
}
export function compareCompactRoutines({npcs=100,minutes=1440,pairs=5,repeats=3}={}){
 validateCohort(npcs);assert(integer(minutes,60,10080)&&integer(pairs,1,9)&&integer(repeats,1,9));
 const samples=[];
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'base-head':'head-base';
  let base,head;
  if(order==='base-head'){base=child('detailed',npcs,minutes,repeats);head=child('compact',npcs,minutes,repeats);}
  else{head=child('compact',npcs,minutes,repeats);base=child('detailed',npcs,minutes,repeats);}
  assert.equal(base.mode,'detailed');assert.equal(head.mode,'compact');assert.equal(base.npcs,npcs);assert.equal(head.npcs,npcs);
  assert(base.memory.gcAvailable&&head.memory.gcAvailable);
  if(samples.length){
   assert.equal(base.stateBytes,samples[0].base.stateBytes);assert.equal(head.stateBytes,samples[0].head.stateBytes);
   assert.deepEqual(head.metrics,samples[0].head.metrics);
  }
  samples.push({base,head,order});
 }
 // summarizePairs compares *common projected* bytes, not the unlike
 // complete detailed vs reduced serialized representations.
 const {saveBytes:retainedProjectionBytes,...paired}=summarizePairs(samples),first=samples[0];
 return {npcs,minutes,repeats,cpuModel:cpus()[0]?.model,node:process.version,...paired,retainedProjectionBytes,
  cpuMs:ratios(samples,r=>r.cpuMs),peakRssKiB:ratios(samples,r=>r.memory.peakRssKiB),
  postGcRssBytes:ratios(samples,r=>r.memory.postGcRssBytes),postGcHeapUsedBytes:ratios(samples,r=>r.memory.postGcHeapUsedBytes),
  serializedStateBytes:ratios(samples,r=>r.stateBytes),detailedReceiptRows:first.base.receiptRows,compactLedgerRows:first.head.ledgerRows,
  agendaTemplates:first.head.agendaTemplates,templateRuns:first.head.templateRuns,compactMetrics:first.head.metrics,
  resourceScope:'fresh whole worker including fixture and verification; final live state and shared pool after releasing reports/inputs',
  scope:'independent real pedestrian resident kernels; retained-field equality only; no social matching, learning or promotion in compact mode'};
}
export function verifyCompactRoutineReplay({npcs=100,days=28}={}){
 validateCohort(npcs);assert(integer(days,1,28));
 let detailed=detailedFixture(npcs),compact=compactFixture(detailed);
 const trace=createHash('sha256'),checkpoints=[];
 const totals={actorMinutes:0,paidMinutes:0,walkedMeters:0,automaticWaterMinutes:0,
  agendaDecisions:0,frontierDispatches:0,peakPending:0,detailedReceiptRows:0,compactLedgerRows:0};
 for(let day=1;day<=days;day++){
  const beforeDetailed=digest(checkpoint('detailed',detailed)),beforeCompact=digest(encodeCompactCheckpoint(compact));
  const a=detailedStep(detailed,1440),b=compactStep(compact,1440);
  const pa=detailedProjection(a),pb=compactProjection(b,compact.pool);
  // Per-person errors identify the first divergent resident and day.
  for(let i=0;i<npcs;i++)assert.deepEqual(pb[i],pa[i],'Retained fields differ: day '+day+' resident '+pa[i].id);
  const raw=encode(pa),hash=digest(raw);assert.equal(digest(encode(pb)),hash);trace.update(hash);
  assert.equal(digest(checkpoint('detailed',detailed)),beforeDetailed);assert.equal(digest(encodeCompactCheckpoint(compact)),beforeCompact);
  for(const {result:r} of a)totals.detailedReceiptRows+=r.receipts.length;
  for(const r of Object.values(b.reports)){
   totals.actorMinutes+=r.elapsed;totals.paidMinutes+=r.paid;totals.walkedMeters+=r.walkedMeters;
   totals.automaticWaterMinutes+=r.automaticWaterMinutes;totals.agendaDecisions+=r.agendaDecisions;
   totals.compactLedgerRows+=Object.keys(r.ledger).length;
  }
  totals.frontierDispatches+=b.metrics.frontierDispatches;totals.peakPending=Math.max(totals.peakPending,b.metrics.peakPending);
  detailed=detailedCheckpoint(detailedState(a));
  const rawCompact=encodeCompactCheckpoint({pool:compact.pool,residents:b.residents});
  compact=decodeCompactCheckpoint(rawCompact);
  assert.equal(encodeCompactCheckpoint(compact),rawCompact);
  const retainedAfter=compact.residents.map(({agendaId,...r})=>({...r,week:compact.pool.template(agendaId).week}));
  assert.deepEqual(retainedAfter,pb.map(({report,currentPosition,...r})=>r));
  checkpoints.push({day,minute:day*1440,fingerprint:hash,frontierDispatches:b.metrics.frontierDispatches,
   detailedStateBytes:Buffer.byteLength(checkpoint('detailed',detailed)),compactStateBytes:Buffer.byteLength(rawCompact)});
 }
 assert.equal(totals.actorMinutes,npcs*days*1440);
 return {npcs,days,minutes:days*1440,...totals,templates:compact.pool.size,traceFingerprint:trace.digest('hex'),checkpoints,
  scope:'independent detailed vs compact daily checkpoint/reload; not integrated city or full actor equivalence'};
}
function options(argv){
 const o={npcs:100,minutes:1440,pairs:5,repeats:3,days:28},seen=new Set();
 for(const a of argv){
  const m=/^--(npcs|minutes|pairs|repeats|days)=(\d+)$/.exec(a);
  assert(m,'Invalid compact comparison argument: '+a);assert(!seen.has(m[1]));seen.add(m[1]);o[m[1]]=Number(m[2]);
 }
 return o;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const argv=process.argv.slice(2);
 if(argv[0]==='--worker'){
  assert.equal(argv.length,5);console.log(JSON.stringify(worker({mode:argv[1],npcs:Number(argv[2]),minutes:Number(argv[3]),repeats:Number(argv[4])})));
 }else{
  const o=options(argv);
  console.log('HYBRID_COMPACT_PAIRED '+JSON.stringify(compareCompactRoutines(o)));
  console.log('HYBRID_COMPACT_REPLAY '+JSON.stringify(verifyCompactRoutineReplay(o)));
 }
}

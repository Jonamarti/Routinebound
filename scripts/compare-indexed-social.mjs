// #38 H4c: paired NPC-only shared-social benchmark with actual indexed
// perception and dynamic detail grace. Same registry, consent, clock,
// social histories and observer trace in both modes. NOT a mixed player
// world/save or a comparison to a different amount of simulated work.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {benchmarkWorld,benchmarkAdvance} from './benchmark-minute.mjs';
import {summarizePairs} from './compare-minute.mjs';
import {executeMinuteCommand,validateMinuteGame,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createDynamicHybridDetailPolicy} from '../web/application/hybrid-dynamic-detail.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {npcSocialSessions} from '../web/domain/npc-social-state.mjs';
import {npcSocialRules} from '../web/application/npc-social.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {skillKeys} from '../web/domain/learning.mjs';
import {districtPlaces} from '../web/domain/district.mjs';
import {createScaleDistrictPlan} from '../web/domain/scale-district-plan.mjs';
import {captureDistrictOccupancy,createOccupancyAccumulator} from './occupancy-minute.mjs';

const script=fileURLToPath(import.meta.url),interval=npcSocialRules.interval;
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const validateCohort=n=>assert([4,10,25,50,100,250,500,1000].includes(n),'Unsupported indexed cohort');
const round=n=>Math.round(n*1000)/1000;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const digest=raw=>createHash('sha256').update(raw).digest('hex');
function sorted(value){
 if(Array.isArray(value))return value.map(sorted);
 if(value!==null&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,sorted(value[k])]));
 return value;
}
const encode=value=>JSON.stringify(sorted(value));
const common=({skills,memory,automaticHydration,...rest})=>rest;
const learning=(id,a)=>({id,skills:a.skills,memory:a.memory,idle:a.idle});
function ledger(entries){
 const sums={};for(const e of entries)sums[e.reason]=(BigInt(sums[e.reason]??'0')+BigInt(e.deltaCents)).toString();
 return sums;
}
function normalized(r){
 return {elapsed:r.elapsed,paid:r.paid,walkedMeters:r.walkedMeters,automaticWaterMinutes:r.automaticWaterMinutes??0,
  agendaDecisions:r.decisions.length,activityMinutes:r.activityMinutes,ledger:ledger(r.receipts)};
}
function playerOf(world){
 const {population,relationships,npcSocial,encounters,initiative,...player}=world;
 return player;
}
function observerStep(observer){
 const r=executeMinuteCommand(observer,{type:'routine.advance',minutes:interval});
 assert(r.ok,r.code+': '+r.error);assert.equal(r.elapsed,interval);return r.state;
}
function fixture(npcs,days){
 validateCohort(npcs);assert(integer(days,1,7));
 const world=benchmarkWorld({npcs,social:true,studentJobs:npcs>=25}),ids=activePopulationIds(world.population);
 // Only a geometry/identity-presence view; never store duplicate actor
 // records, and never pass this minimal roster to a canonical validator.
 const roster={actors:Object.fromEntries(ids.map(id=>[id,true]))};
 const observers=[playerOf(world)];
 for(let t=interval;t<=days*1440;t+=interval)observers.push(observerStep(observers.at(-1)));
 return {world,ids,roster,observers};
}
function labFor(f,deferQuietSleep=false,reuseDetailedDrafts=false){
 const lab=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep,reuseDetailedDrafts});
 lab.enableIndexedSocial(f.world);
 return {lab,policy:createDynamicHybridDetailPolicy()};
}
function observe(f,driver,index,mode){
 const observer=f.observers[index],view=driver.lab.socialView();
 assert.equal(view.minute,observer.timeline.minute);
 const contacts=driver.lab.indexedContacts(observer,npcIdentity('p').home);
 const metadata={timeline:observer.timeline,population:f.roster,relationships:view.relationships,npcSocial:view.policy};
 const requested=driver.policy.reconcile(metadata,{localContacts:contacts});
 // Both modes evaluate exactly the same requested dynamic policy. The
 // detailed control deliberately keeps all individuals detailed.
 const target=mode==='detailed'?{...requested,lod1:f.ids,lod2:[],lod3:[]}:requested;
 const applied=driver.lab.applyDetailPlan(target);
 assert.equal(applied.blocked.length,0,'Unexpected blocked detail request');
 return {contacts,requested,applied,policy:view.policy,relationships:view.relationships};
}
const totals=()=>({boundaries:0,actorMinutes:0,detailedActorMinutes:0,compactActorMinutes:0,frontierDispatches:0,practiceBlocks:0,
 observedContacts:0,promotions:0,socialPromotions:0,demotions:0,relabels:0,started:0,completed:0,
 geometryChanges:0,consentChecks:0,candidateChecks:0});
function addPlan(total,o){
 total.observedContacts+=o.contacts.length;
 for(const {from,to} of o.applied.transitions){
  if(to===1)total.promotions++;
  else if(from===1)total.demotions++;
  else total.relabels++;
 }
}
function addWindow(total,out){
 total.boundaries++;
 const m=out.metrics;total.actorMinutes+=m.residentCount*interval;
 total.detailedActorMinutes+=m.detailedCount*interval;total.compactActorMinutes+=m.compactCount*interval;
 total.frontierDispatches+=m.frontierDispatches;total.practiceBlocks+=m.learning.blocks;
 total.started+=out.started.length;total.completed+=out.completed.length;total.socialPromotions+=out.promotions.length;
 for(const k of ['geometryChanges','consentChecks','candidateChecks'])total[k]+=out.socialMetrics[k];
 if(m.detailedDrafts){
  const d=total.detailedDrafts??={};
  for(const [k,v] of Object.entries(m.detailedDrafts))d[k]=(d[k]??0)+v;
 }
 if(m.quietSleep){
  const q=total.quietSleep??={starts:0,deferredSlices:0,deferredMinutes:0,settlements:0,settledMinutes:0,peakPending:0};
  for(const k of ['starts','deferredSlices','deferredMinutes','settlements','settledMinutes'])q[k]+=m.quietSleep[k];
  q.peakPending=Math.max(q.peakPending,m.quietSleep.pending);
 }
}
function sample(lab,ids){
 const fields=[],skills=[];
 for(const id of ids){
  const a=lab.readActor(id);
  fields.push({id,state:common(a)});skills.push(learning(id,a));
 }
 return {fields,skills};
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
 assert(maxSkillError<=.5&&maxMemoryError<=.5,'Indexed cohort exceeded provisional learning tolerance');
 return {samples,maxSkillError,maxMemoryError,meanSkillError:skillSum/samples,meanMemoryError:memorySum/samples};
}
function onePass(f,mode,telemetry=null){
 const owned=mode.endsWith('-owned');mode=mode.replace(/-owned$/,'');
 const init=performance.now();
 const driver=labFor(f,mode==='deferred',owned),metrics=totals(),trace=createHash('sha256');
 if(telemetry)telemetry.initializationMs=performance.now()-init;
 let wall=0,cpuMs=0,projectionBytes=0;
 const record=value=>{const raw=encode(value);trace.update(raw);projectionBytes+=Buffer.byteLength(raw);};
 // Includes actual indexed queries, dynamic classification, detail
 // transitions, dispatch, consent, matching, contacts and histories.
 // Excludes fixture/observer generation and verification/hashing.
 let cpu=process.cpuUsage(),start=performance.now();
 let o=observe(f,driver,0,mode);
 wall+=performance.now()-start;let spent=process.cpuUsage(cpu);cpuMs+=(spent.user+spent.system)/1000;
 addPlan(metrics,o);record([o.contacts,o.requested,o.policy,o.relationships]);
 for(let index=1;index<f.observers.length;index++){
  cpu=process.cpuUsage();start=performance.now();
  const out=driver.lab.advanceIndexedSocial(f.observers[index].timeline.minute);
  o=observe(f,driver,index,mode);
  const boundaryMs=performance.now()-start;
  wall+=boundaryMs;spent=process.cpuUsage(cpu);cpuMs+=(spent.user+spent.system)/1000;
  addWindow(metrics,out);addPlan(metrics,o);
  record([out.reports,out.started,out.completed,o.contacts,o.requested,o.policy,o.relationships]);
  if(telemetry){telemetry.boundaryMs.push(boundaryMs);telemetry.sampleMemory();}
 }
 const projectionStart=performance.now();
 const observed=sample(driver.lab,f.ids);
 if(telemetry)telemetry.materializeMs=performance.now()-projectionStart;
 record(observed.fields);
 const diagnosticStart=performance.now();
 const view=driver.lab.socialView(),stateBytes=Buffer.byteLength(JSON.stringify({
  representations:driver.lab.inspectRepresentations(),policy:view.policy,relationships:view.relationships,
  reserved:view.reserved,detail:driver.policy.current()
 }));
 if(telemetry){telemetry.diagnosticSerializeMs=performance.now()-diagnosticStart;telemetry.sampleMemory();}
 assert.equal(metrics.actorMinutes,f.ids.length*(f.observers.length-1)*interval);
 if(mode!=='detailed')assert(metrics.compactActorMinutes>0&&metrics.detailedActorMinutes>0&&metrics.demotions>0);
 return {driver,metrics,spatial:view.spatial,advanceMs:wall,cpuMs,fingerprint:trace.digest('hex'),
  saveBytes:projectionBytes,stateBytes,skills:observed.skills};
}
// A single measured pass. The orchestrator starts one fresh Node process
// for every repetition. No timing threshold changes simulation semantics.
export function measureIndexedScaleCase({npcs=100,days=1,mode='deferred'}={}){
 validateCohort(npcs);assert(integer(days,1,7)&&['detailed','mixed','deferred'].includes(mode));
 let peakHeapUsedBytes=0;
 const telemetry={boundaryMs:[],sampleMemory(){peakHeapUsedBytes=Math.max(peakHeapUsedBytes,process.memoryUsage().heapUsed);}};
 const fixtureStart=performance.now();
 let f=fixture(npcs,days);
 const fixtureMs=performance.now()-fixtureStart;
 const inputHash=digest(encode(f.world)),observerHash=digest(encode(f.observers));
 telemetry.sampleMemory();
 if(globalThis.gc)globalThis.gc();
 const r=onePass(f,mode+'-owned',telemetry);
 assert.equal(digest(encode(f.world)),inputHash);assert.equal(digest(encode(f.observers)),observerHash);
 assert.equal(r.metrics.boundaries,days*1440/interval);assert.equal(r.metrics.actorMinutes,npcs*days*1440);
 const latencies=telemetry.boundaryMs.sort((a,b)=>a-b);
 const percentile=p=>round(latencies[Math.max(0,Math.ceil(latencies.length*p)-1)]);
 assert.equal(latencies.length,r.metrics.boundaries);
 f=null;
 if(globalThis.gc)globalThis.gc();
 const mem=process.memoryUsage();
 assert.equal(r.driver.lab.size,npcs);
 return {npcs,days,mode,ownedDetailedDrafts:true,fixtureMs:round(fixtureMs),initializationMs:round(telemetry.initializationMs),
  coreWallMs:round(r.advanceMs),coreCpuMs:round(r.cpuMs),
  boundaryMs:{p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:percentile(1)},
  materializeMs:round(telemetry.materializeMs),diagnosticSerializeMs:round(telemetry.diagnosticSerializeMs),
  peakRssKiB:process.resourceUsage().maxRSS,peakSampledHeapBytes:peakHeapUsedBytes,postGcHeapUsedBytes:mem.heapUsed,
  gcAvailable:typeof globalThis.gc==='function',diagnosticStateBytes:r.stateBytes,commonProjectionBytes:r.saveBytes,
  fingerprint:r.fingerprint,learningFingerprint:digest(encode(r.skills)),fixtureFingerprint:inputHash,
  metrics:r.metrics,spatial:r.spatial};
}
function worker({mode,npcs,repeats}){
 validateCohort(npcs);assert(['detailed','mixed','deferred','detailed-owned','deferred-owned'].includes(mode)&&integer(repeats,1,9));
 let f=fixture(npcs,1);const inputHash=digest(encode(f.world)),observerHash=digest(encode(f.observers));
 let warm=onePass(f,mode);
 const expected={fingerprint:warm.fingerprint,saveBytes:warm.saveBytes,stateBytes:warm.stateBytes,skills:warm.skills,metrics:warm.metrics,spatial:warm.spatial};
 warm=null;if(globalThis.gc)globalThis.gc();
 const times=[],cpuTimes=[];let last=null;
 for(let i=0;i<repeats;i++){
  last=null;const r=onePass(f,mode);times.push(r.advanceMs);cpuTimes.push(r.cpuMs);
  for(const k of Object.keys(expected))assert.deepEqual(r[k],expected[k]);
  assert.equal(digest(encode(f.world)),inputHash);assert.equal(digest(encode(f.observers)),observerHash);
  last=r;
 }
 f=null;if(globalThis.gc)globalThis.gc();
 const mem=process.memoryUsage(),memory={peakRssKiB:process.resourceUsage().maxRSS,postGcRssBytes:mem.rss,
  postGcHeapUsedBytes:mem.heapUsed,gcAvailable:typeof globalThis.gc==='function'};
 // Both actual resident registries, social state and spatial index are
 // live at their respective resource sample; observer fixture released.
 assert.equal(last.driver.lab.size,npcs);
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
export function compareIndexedSocial({npcs=100,pairs=5,repeats=3,deferQuietSleep=false}={}){
 validateCohort(npcs);assert(integer(pairs,1,9)&&integer(repeats,1,9)&&typeof deferQuietSleep==='boolean');
 const baseMode=deferQuietSleep?'mixed':'detailed',headMode=deferQuietSleep?'deferred':'mixed';
 const samples=[],learningErrors=[];
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'base-head':'head-base';let base,head;
  if(order==='base-head'){base=child(baseMode,npcs,repeats);head=child(headMode,npcs,repeats);}
  else{head=child(headMode,npcs,repeats);base=child(baseMode,npcs,repeats);}
  assert.equal(base.mode,baseMode);assert.equal(head.mode,headMode);
  assert(base.memory.gcAvailable&&head.memory.gcAvailable);
  if(deferQuietSleep){
   for(const k of ['compactActorMinutes','detailedActorMinutes','promotions','socialPromotions','demotions','relabels'])
    assert.equal(base.metrics[k],head.metrics[k],k+' differs');
   assert(head.metrics.quietSleep.deferredSlices>0);
  }else assert.equal(base.metrics.compactActorMinutes,0);
  assert.equal(base.metrics.actorMinutes,head.metrics.actorMinutes);
  for(const k of ['boundaries','observedContacts','started','completed','geometryChanges','consentChecks','candidateChecks'])
   assert.equal(base.metrics[k],head.metrics[k],k+' differs');
  assert.deepEqual(base.spatial,head.spatial);
  const error=compareLearning(base.skills,head.skills);
  // Same reduced model; only mathematically equivalent idle splitting
  // differs. Do not spend the full detailed-vs-reduced error budget.
  if(deferQuietSleep)assert(error.maxSkillError<1e-8&&error.maxMemoryError<1e-8,'Quiet sleep changed learning model');
  learningErrors.push(error);
  if(samples.length){
   assert.deepEqual(base.skills,samples[0].base.skills);assert.deepEqual(head.skills,samples[0].head.skills);
   assert.deepEqual(base.metrics,samples[0].base.metrics);assert.deepEqual(head.metrics,samples[0].head.metrics);
   assert.equal(base.stateBytes,samples[0].base.stateBytes);assert.equal(head.stateBytes,samples[0].head.stateBytes);
  }
  samples.push({base,head,order});
 }
 const {saveBytes:commonProjectionBytes,...paired}=summarizePairs(samples);
 return {npcs,minutes:1440,repeats,baseMode,headMode,...paired,commonProjectionBytes,node:process.version,cpuModel:cpus()[0]?.model,
  cpuMs:ratios(samples,r=>r.cpuMs),peakRssKiB:ratios(samples,r=>r.memory.peakRssKiB),
  postGcRssBytes:ratios(samples,r=>r.memory.postGcRssBytes),postGcHeapUsedBytes:ratios(samples,r=>r.memory.postGcHeapUsedBytes),
  representationBytes:ratios(samples,r=>r.stateBytes),detailedMetrics:samples[0].base.metrics,mixedMetrics:samples[0].head.metrics,
  spatial:samples[0].head.spatial,learningErrors:learningErrors[0],
  scope:deferQuietSleep?'same mixed indexed NPC-only kernel, eager vs quiet sleep anchors; no player interaction or production integration':
   'same indexed NPC-only social kernel; real observer trace and dynamic detail policy; no player interaction or production integration',
  resourceScope:'whole fresh worker; final actual lab/policy/index live; diagnostic JSON includes social state but is not a game save or index serialization'};
}
// Paired exact same-mode comparison. Only the private detailed draft
// mechanism differs; the reduced learning model and all actor work match.
export function compareHybridOwnedDrafts({npcs=100,pairs=5,repeats=3,mode='deferred'}={}){
 validateCohort(npcs);assert(integer(pairs,1,9)&&integer(repeats,1,9)&&['detailed','deferred'].includes(mode));
 const samples=[],headMode=mode+'-owned';
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'base-head':'head-base';let base,head;
  if(order==='base-head'){base=child(mode,npcs,repeats);head=child(headMode,npcs,repeats);}
  else{head=child(headMode,npcs,repeats);base=child(mode,npcs,repeats);}
  assert(base.memory.gcAvailable&&head.memory.gcAvailable);
  assert.equal(base.mode,mode);assert.equal(head.mode,headMode);
  const {detailedDrafts,...metrics}=head.metrics;
  assert(detailedDrafts.npcGuardedDraftClones>0&&detailedDrafts.npcDenseWeekCacheHits>0);
  assert.deepEqual(metrics,base.metrics);
  assert.deepEqual(base.skills,head.skills);assert.deepEqual(base.spatial,head.spatial);
  assert.equal(base.stateBytes,head.stateBytes);assert.equal(base.fingerprint,head.fingerprint);
  assert.equal(base.saveBytes,head.saveBytes);
  if(samples.length){
   assert.deepEqual(base.metrics,samples[0].base.metrics);
   assert.deepEqual(head.metrics,samples[0].head.metrics);
   assert.deepEqual(base.skills,samples[0].base.skills);
  }
  samples.push({base,head,order});
 }
 const {saveBytes:commonProjectionBytes,...paired}=summarizePairs(samples);
 return {npcs,mode,repeats,...paired,commonProjectionBytes,node:process.version,cpuModel:cpus()[0]?.model,
  cpuMs:ratios(samples,r=>r.cpuMs),peakRssKiB:ratios(samples,r=>r.memory.peakRssKiB),
  postGcHeapUsedBytes:ratios(samples,r=>r.memory.postGcHeapUsedBytes),
  detailedDrafts:samples[0].head.metrics.detailedDrafts,metrics:samples[0].base.metrics,
  scope:'same indexed NPC-only mode, native detailed drafts vs private frozen agenda reuse; no public engine activation'};
}
// Independent canonical oracle at every boundary. No reference actor
// feeds the mixed registry after initialization. The external observer
// trace is checked against Alex's actual canonical player state.
export function verifyIndexedSocialReplay({npcs=100,days=7,deferQuietSleep=false,reuseDetailedDrafts=false,auditScale=false}={}){
 assert.equal(typeof deferQuietSleep,'boolean');
 const f=fixture(npcs,days),driver=labFor(f,deferQuietSleep,reuseDetailedDrafts),oracle=createDynamicHybridDetailPolicy(),metrics=totals(),trace=createHash('sha256');
 let world=f.world,maxSkillError=0,maxMemoryError=0,samples=0;
 const checkpoints=[],persistence=[];
 const places=auditScale&&npcs>100?[...districtPlaces,...createScaleDistrictPlan(npcs).places]:districtPlaces;
 const occupancy=auditScale?createOccupancyAccumulator(places,0):null;
 function verifyObservation(o){
  assert.deepEqual(o.contacts,localNpcContacts(world).map(({name,...c})=>c));
  assert.deepEqual(o.requested,oracle.reconcile(world),'Dynamic detail mismatch at '+world.timeline.minute);
  assert.deepEqual(o.policy,world.npcSocial);assert.deepEqual(o.relationships,world.relationships);
 }
 let o=observe(f,driver,0,'mixed');verifyObservation(o);addPlan(metrics,o);
 for(let index=1;index<f.observers.length;index++){
  const out=driver.lab.advanceIndexedSocial(f.observers[index].timeline.minute);
  const r=benchmarkAdvance(world,interval);world=r.state;
  assert.deepEqual(playerOf(world),f.observers[index],'Observer trajectory differs');
  assert.deepEqual(out.started,npcSocialSessions(world.npcSocial));
  assert.deepEqual(out.completed,r.npcEncountersCompleted??[]);
  o=observe(f,driver,index,'mixed');verifyObservation(o);addWindow(metrics,out);addPlan(metrics,o);
  const actual=sample(driver.lab,f.ids),reference={fields:[],skills:[]};
  for(const id of f.ids){
   const a=npcActor(world,id);
   reference.fields.push({id,state:common(a)});reference.skills.push(learning(id,a));
   assert.deepEqual(out.reports[id],normalized(r.npcReports[id]),'Resource mismatch '+id+' at '+world.timeline.minute);
  }
  for(let i=0;i<npcs;i++)assert.deepEqual(actual.fields[i],reference.fields[i],'Actor mismatch '+f.ids[i]+' at '+world.timeline.minute);
  const error=compareLearning(reference.skills,actual.skills);samples+=error.samples;
  maxSkillError=Math.max(maxSkillError,error.maxSkillError);maxMemoryError=Math.max(maxMemoryError,error.maxMemoryError);
  const hash=digest(encode([actual.fields,out.reports,o.contacts,o.requested,o.policy,o.relationships]));trace.update(hash);
  if(occupancy)occupancy.observe(captureDistrictOccupancy(world,places));
  if(world.timeline.minute%1440===0){
   checkpoints.push({day:world.timeline.minute/1440,minute:world.timeline.minute,fingerprint:hash,
    completed:metrics.completed,relationshipEdges:Object.keys(world.relationships.edges).length,
    maxSkillError,maxMemoryError});
   // Canonical save reload only; the mixed registry is not a save format.
   if(auditScale){
    let t=performance.now();const raw=JSON.stringify(world),saveMs=performance.now()-t;
    t=performance.now();const loaded=loadMinuteGame(raw),loadMs=performance.now()-t;
    assert.deepEqual(loaded,world,'Canonical checkpoint reload differs');world=loaded;
    persistence.push({day:world.timeline.minute/1440,saveBytes:Buffer.byteLength(raw),saveMs:round(saveMs),loadMs:round(loadMs)});
   }else world=loadMinuteGame(JSON.stringify(world));
   assert(validateMinuteGame(world));
  }
 }
 assert.equal(metrics.actorMinutes,npcs*days*1440);assert.equal(checkpoints.length,days);
 let scaleAudit;
 if(occupancy){
  const {venues,...counts}=occupancy.summary();
  assert.equal(counts.samples,days*1440/interval);assert.equal(counts.personSamples,(npcs+1)*counts.samples);
  const overLimit=venues.filter(v=>v.samplesAboveLimit>0).map(v=>({id:v.id,capacity:v.capacity,metric:v.capacityMetric,peak:v.peakUse,samplesAboveLimit:v.samplesAboveLimit}));
  scaleAudit={persistence,occupancy:{...counts,venueCount:venues.length,overLimit,withinSampledLimits:overLimit.length===0,
   scope:'canonical committed state at 15-minute boundaries; capacity metadata, not continuous admission proof'}};
 }
 return {npcs,days,deferQuietSleep,...metrics,samples,maxSkillError,maxMemoryError,traceFingerprint:trace.digest('hex'),
  spatial:driver.lab.socialView().spatial,checkpoints,...(auditScale?{scaleAudit}:{}),
  scope:'NPC-only indexed social replay against the actual canonical world every 15 minutes; independent mixed state; only canonical reload'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const argv=process.argv.slice(2);
 if(argv[0]==='--worker'){
  assert.equal(argv.length,4);console.log(JSON.stringify(worker({mode:argv[1],npcs:Number(argv[2]),repeats:Number(argv[3])})));
 }else{
  const o={npcs:100,pairs:5,repeats:3,days:7},seen=new Set();
  for(const a of argv){
   const m=/^--(npcs|pairs|repeats|days|deferQuietSleep)=(\d+|true|false)$/.exec(a);
   assert(m,'Invalid indexed social argument '+a);assert(!seen.has(m[1]));seen.add(m[1]);
   if(m[1]==='deferQuietSleep'){assert(['true','false'].includes(m[2]));o[m[1]]=m[2]==='true';}
   else{assert(/^\d+$/.test(m[2]));o[m[1]]=Number(m[2]);}
  }
  console.log((o.deferQuietSleep?'HYBRID_QUIET_SLEEP_PAIRED ':'HYBRID_INDEXED_PAIRED ')+JSON.stringify(compareIndexedSocial(o)));
  console.log((o.deferQuietSleep?'HYBRID_QUIET_SLEEP_REPLAY ':'HYBRID_INDEXED_REPLAY ')+JSON.stringify(verifyIndexedSocialReplay(o)));
 }
}

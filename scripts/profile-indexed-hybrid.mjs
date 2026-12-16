// #38 H4f: diagnostic phase attribution for the actual indexed NPC-only lab.
// Same real roster and player observer trajectory as compare-indexed-social.
// No production engine imports of this script, new LOD rule or scale claim.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {cpus} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {benchmarkWorld} from './benchmark-minute.mjs';
import {executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createDynamicHybridDetailPolicy} from '../web/application/hybrid-dynamic-detail.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {npcSocialRules} from '../web/application/npc-social.mjs';

const interval=npcSocialRules.interval;
const modes=['detailed','mixed','deferred'];
const sizes=[4,10,25,50,100];
const round=n=>Math.round(n*1000)/1000;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const phaseNames=['setup','advanceIndexedSocial','socialView','indexedContacts','reconcileDetail','applyDetailPlan','verification'];
const coreNames=phaseNames.slice(1,-1);
const fingerprint=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');

function fixture(npcs){
 const world=benchmarkWorld({npcs,social:true,studentJobs:npcs>=25}),ids=activePopulationIds(world.population);
 const {population,relationships,npcSocial,encounters,initiative,...player}=world;
 const observers=[player],roster={actors:Object.fromEntries(ids.map(id=>[id,true]))};
 for(let elapsed=interval;elapsed<=1440;elapsed+=interval){
  const r=executeMinuteCommand(observers.at(-1),{type:'routine.advance',minutes:interval});
  assert(r.ok,r.code+': '+r.error);assert.equal(r.elapsed,interval);observers.push(r.state);
 }
 return {world,ids,roster,observers};
}

function onePass(f,mode){
 const phases=Object.fromEntries(phaseNames.map(name=>[name,{calls:0,wallMs:0,cpuMs:0}]));
 function timed(name,fn){
  const cpu=process.cpuUsage(),start=performance.now();
  const result=fn(),elapsed=performance.now()-start,spent=process.cpuUsage(cpu);
  const p=phases[name];p.calls++;p.wallMs+=elapsed;p.cpuMs+=(spent.user+spent.system)/1000;
  return result;
 }
 const {lab,policy}=timed('setup',()=>{
  const lab=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep:mode==='deferred'});
  lab.enableIndexedSocial(f.world);
  return {lab,policy:createDynamicHybridDetailPolicy()};
 });
 const trace=createHash('sha256'),metrics={boundaries:0,actorMinutes:0,frontiers:0,geometryChanges:0,consentChecks:0,
  contacts:0,started:0,completed:0,promotions:0,demotions:0,relabels:0,unchangedPlans:0,planRows:0};
 for(let i=0;i<f.observers.length;i++){
  const observer=f.observers[i],minute=observer.timeline.minute;
  let out=null;
  if(i){
   out=timed('advanceIndexedSocial',()=>lab.advanceIndexedSocial(minute));
   metrics.boundaries++;metrics.actorMinutes+=out.metrics.residentCount*interval;
   metrics.frontiers+=out.metrics.frontierDispatches;metrics.geometryChanges+=out.socialMetrics.geometryChanges;
   metrics.consentChecks+=out.socialMetrics.consentChecks;metrics.started+=out.started.length;
   metrics.completed+=out.completed.length;
  }
  const view=timed('socialView',()=>lab.socialView());
  const contacts=timed('indexedContacts',()=>lab.indexedContacts(observer,npcIdentity('p').home));
  const requested=timed('reconcileDetail',()=>policy.reconcile({timeline:observer.timeline,population:f.roster,
   relationships:view.relationships,npcSocial:view.policy},{localContacts:contacts}));
  const target=mode==='detailed'?{...requested,lod1:f.ids,lod2:[],lod3:[]}:requested;
  const applied=timed('applyDetailPlan',()=>lab.applyDetailPlan(target));
  timed('verification',()=>{
   assert.equal(view.minute,minute);assert.equal(applied.blocked.length,0);
   assert.equal(applied.lod1.length+applied.lod2.length+applied.lod3.length,f.ids.length);
   metrics.planRows+=f.ids.length;metrics.contacts+=contacts.length;
   if(!applied.transitions.length)metrics.unchangedPlans++;
   for(const {from,to} of applied.transitions){
    if(to===1)metrics.promotions++;
    else if(from===1)metrics.demotions++;
    else metrics.relabels++;
   }
   trace.update(JSON.stringify([minute,out?.reports??null,out?.started??[],out?.completed??[],
    contacts,requested,applied,view.policy,view.relationships]));
  });
 }
 timed('verification',()=>{
  assert.equal(lab.size,f.ids.length);
  assert.equal(metrics.boundaries,1440/interval);assert.equal(metrics.actorMinutes,f.ids.length*1440);
  trace.update(JSON.stringify(f.ids.map(id=>[id,lab.readActor(id)])));
  trace.update(JSON.stringify(lab.socialView()));
 });
 const wallMs=coreNames.reduce((sum,k)=>sum+phases[k].wallMs,0);
 const cpuMs=coreNames.reduce((sum,k)=>sum+phases[k].cpuMs,0);
 return {fingerprint:trace.digest('hex'),metrics,phases,wallMs,cpuMs};
}

export function profileIndexedHybrid({npcs=100,mode='deferred',repeats=3}={}){
 assert(sizes.includes(npcs),'Unsupported integrated NPC fixture');
 assert(modes.includes(mode),'Unknown hybrid profile mode');
 assert(Number.isSafeInteger(repeats)&&repeats>=1&&repeats<=9,'Invalid repeats');
 const f=fixture(npcs),inputHash=fingerprint([f.world,f.observers]);
 const warm=onePass(f,mode),runs=[];
 for(let i=0;i<repeats;i++){
  const r=onePass(f,mode);
  // Only compare exact same-mode repetitions. Learning differs between
  // detailed and compact modes; compare-indexed-social owns that audit.
  assert.equal(r.fingerprint,warm.fingerprint);assert.deepEqual(r.metrics,warm.metrics);
  assert.equal(fingerprint([f.world,f.observers]),inputHash,'Fixture changed');
  runs.push(r);
 }
 const phases=phaseNames.map(name=>{
  const wall=runs.map(r=>r.phases[name].wallMs),cpu=runs.map(r=>r.phases[name].cpuMs);
  const share=coreNames.includes(name)?median(runs.map(r=>100*r.phases[name].wallMs/r.wallMs)):null;
  return {name,calls:warm.phases[name].calls,wallMedianMs:round(median(wall)),
   wallRangeMs:[round(Math.min(...wall)),round(Math.max(...wall))],cpuMedianMs:round(median(cpu)),
   coreWallSharePercent:share===null?null:round(share)};
 });
 return {npcs,mode,minutes:1440,repeats,node:process.version,cpuModel:cpus()[0]?.model,
  fingerprint:warm.fingerprint,metrics:warm.metrics,phases,
  coreWallMedianMs:round(median(runs.map(r=>r.wallMs))),coreCpuMedianMs:round(median(runs.map(r=>r.cpuMs))),
  scope:'diagnostic phase attribution in the actual fixed-interval NPC-only indexed lab; excludes fixture, setup and verification from core total; includes timer overhead; no player commands or production activation',
  limits:'current real fixture supports at most 100 NPCs; no synthetic scaling claim, no cross-mode speedup gate, no attribution inside advanceIndexedSocial'};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const options={npcs:100,mode:'deferred',repeats:3},seen=new Set();
 for(const a of process.argv.slice(2)){
  const m=/^--(npcs|mode|repeats)=(.+)$/.exec(a);
  assert(m,'Invalid profile argument '+a);assert(!seen.has(m[1]),'Duplicate '+m[1]);seen.add(m[1]);
  options[m[1]]=m[1]==='mode'?m[2]:Number(m[2]);
 }
 const selected=options.mode==='all'?modes:[options.mode];
 for(const mode of selected)console.log('HYBRID_PHASE_PROFILE '+JSON.stringify(profileIndexedHybrid({...options,mode})));
}

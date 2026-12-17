// #38 L6a: sample actual committed positions and primary activities.
// Capacities are descriptive metadata, not an admission rule. Never infer
// a visitor from a scheduled activity or count a journey as an arrival.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {cpus} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {benchmarkWorld,benchmarkAdvance} from './benchmark-minute.mjs';
import {loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {districtPlaces,districtPlaceCapacity,workplaceCapacity,studyPlaceCapacity,trainingPlaceCapacity} from '../web/domain/district.mjs';
import {clockParts,MINUTES_PER_DAY} from '../web/domain/clock.mjs';
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const sorted=x=>Array.isArray(x)?x.map(sorted):x&&typeof x==='object'?
 Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(sorted(x))).digest('hex');
const hash=()=>createHash('sha256');
const usageFor=id=>workplaceCapacity(id)>0?'work':studyPlaceCapacity(id)>0?'study':trainingPlaceCapacity(id)>0?'train':'present';
const newPlace=()=>({present:0,work:0,study:0,train:0,social:0,conversation:0});
export function captureDistrictOccupancy(state,places=districtPlaces){
 const byPlace=Object.fromEntries(places.map(p=>[p.id,newPlace()]));
 const ids=activePopulationIds(state.population),actors=[state,...ids.map(id=>npcActor(state,id))];
 let offNode=0,travelling=0;
 for(const actor of actors){
  const activity=actor.timeline.activity?.id;
  if(actor.place===null){
   offNode++;if(activity==='travel')travelling++;continue;
  }
  assert(Object.hasOwn(byPlace,actor.place),'Unknown physical place');
  const at=byPlace[actor.place];at.present++;
  if(['work','study','train','social','conversation'].includes(activity))at[activity]++;
 }
 assert.equal(sum(Object.values(byPlace).map(p=>p.present))+offNode,actors.length);
 return {minute:state.timeline.minute,actors:actors.length,offNode,travelling,byPlace};
}
const peak=()=>({count:0,minute:null});
function bump(p,n,minute){if(p.minute===null||n>p.count){p.count=n;p.minute=minute;}}
function venueStats(id){
 const capacity=districtPlaceCapacity(id);
 return {id,capacity:capacity?.limit??null,capacityMetric:capacity?usageFor(id):null,
  peakPresent:peak(),peakUse:peak(),samplesAtLimit:0,samplesAboveLimit:0,presentSum:0,useSum:0,
  maxPresentAtHour:{weekday:Array(24).fill(0),weekend:Array(24).fill(0)},
  maxUseAtHour:{weekday:Array(24).fill(0),weekend:Array(24).fill(0)},
  coarse15PeakPresent:peak(),coarse15PeakUse:peak()};
}
export function createOccupancyAccumulator(places=districtPlaces,coarsePhase=1){
 const venues=Object.fromEntries(places.map(p=>[p.id,venueStats(p.id)]));
 let samples=0,coarse15Samples=0,previous=-1,personSamples=0,offNodeSamples=0;
 const peakOffNode=peak(),peakTravelling=peak();
 return {
  observe(snapshot){
   const {minute,actors,offNode,travelling,byPlace}=snapshot;
   assert(minute>previous,'Samples must be chronological');
   assert.equal(sum(Object.values(byPlace).map(p=>p.present))+offNode,actors);
   assert(Number.isSafeInteger(travelling)&&travelling>=0&&travelling<=offNode);
   const p=clockParts(minute),period=p.dayIndex<5?'weekday':'weekend',coarse=(minute-coarsePhase)%15===0;
   previous=minute;samples++;personSamples+=actors;offNodeSamples+=offNode;
   if(coarse)coarse15Samples++;
   bump(peakOffNode,offNode,minute);bump(peakTravelling,travelling,minute);
   for(const [id,v] of Object.entries(venues)){
    const row=byPlace[id],present=row.present,use=row[v.capacityMetric??'present'];
    assert(Number.isSafeInteger(present)&&Number.isSafeInteger(use)&&use>=0&&present>=use);
    bump(v.peakPresent,present,minute);bump(v.peakUse,use,minute);
    v.presentSum+=present;v.useSum+=use;
    v.maxPresentAtHour[period][p.hour]=Math.max(v.maxPresentAtHour[period][p.hour],present);
    v.maxUseAtHour[period][p.hour]=Math.max(v.maxUseAtHour[period][p.hour],use);
    if(v.capacity!==null){if(use===v.capacity)v.samplesAtLimit++;if(use>v.capacity)v.samplesAboveLimit++;}
    if(coarse){bump(v.coarse15PeakPresent,present,minute);bump(v.coarse15PeakUse,use,minute);}
   }
  },
  summary(){
   assert.equal(sum(Object.values(venues).map(v=>v.presentSum))+offNodeSamples,personSamples);
   return structuredClone({samples,coarse15Samples,personSamples,offNodeSamples,peakOffNode,peakTravelling,venues:Object.values(venues)});
  }
 };
}
const counters=()=>({elapsed:0,paid:0,practice:0,walkedMeters:0,water:0,secondaryPractice:0,activities:{},secondary:{},receipts:hash()});
function add(target,source={}){
 for(const [key,n] of Object.entries(source))target[key]=(target[key]??0)+n;
}
function credit(a,r,walked){
 a.elapsed+=r.elapsed;a.paid+=r.paid;a.practice+=r.practice;a.walkedMeters+=walked;
 a.water+=r.automaticWaterMinutes??0;a.secondaryPractice+=r.secondaryPractice??0;
 add(a.activities,r.activityMinutes);add(a.secondary,r.secondaryMinutes);
 for(const entry of r.receipts)a.receipts.update(JSON.stringify(sorted(entry))+'\n');
}
function newTrace(ids){return {actors:Object.fromEntries(['p',...ids].map(id=>[id,counters()])),meetings:hash(),sessions:0};}
function updateTrace(trace,r,ids){
 credit(trace.actors.p,r,r.travelMeters.walk??0);
 for(const id of ids){const n=r.npcReports[id];credit(trace.actors[id],n,n.walkedMeters);}
 for(const session of r.npcEncountersCompleted??[]){trace.meetings.update(JSON.stringify(sorted(session))+'\n');trace.sessions++;}
}
function traceSummary(t){
 return {sessions:t.sessions,meetings:t.meetings.copy().digest('hex'),
  actors:Object.fromEntries(Object.entries(t.actors).map(([id,a])=>[id,{...a,receipts:a.receipts.copy().digest('hex')}]))};
}
export function auditDistrictOccupancy({npcs=50,social=true,days=7,interval=5}={}){
 assert([25,50,100].includes(npcs),'Occupancy supports employed 25, 50 or 100 NPC fixtures');
 assert.equal(typeof social,'boolean');assert(Number.isSafeInteger(days)&&days>=1&&days<=7);
 assert([1,5,15].includes(interval),'Sampling interval must be 1, 5 or 15 minutes');
 const initial=benchmarkWorld({npcs,social,studentJobs:true}),ids=activePopulationIds(initial.population);
 assert.equal(ids.length,npcs);
 const end=days*MINUTES_PER_DAY,phase=interval===1?0:1;
 const acc=createOccupancyAccumulator(),trace=newTrace(ids),start=performance.now();
 let state=initial;
 const to=minute=>{
  if(state.timeline.minute===minute)return;
  const r=benchmarkAdvance(state,minute-state.timeline.minute);
  updateTrace(trace,r,ids);state=r.state;
 };
 for(let minute=phase;minute<end;minute+=interval){
  to(minute);acc.observe(captureDistrictOccupancy(state));
  // Exercise ordinary save boundaries without retaining all past worlds.
  if((minute-phase)%MINUTES_PER_DAY===0&&minute>phase)state=loadMinuteGame(JSON.stringify(state));
 }
 to(end);
 const observed=traceSummary(trace),elapsedMs=performance.now()-start;
 const reference=benchmarkAdvance(initial,end),referenceTrace=newTrace(ids);
 updateTrace(referenceTrace,reference,ids);
 assert.deepEqual(state,reference.state,'Sampled replay changed the final world');
 assert.deepEqual(observed,traceSummary(referenceTrace),'Sampled replay changed actor activity, receipt or meeting trace');
 const stats=acc.summary();
 assert.equal(stats.samples,end/interval);assert.equal(stats.personSamples,(npcs+1)*stats.samples);
 return {npcs,actors:npcs+1,social,days,interval,phase,elapsedMs:Math.round(elapsedMs),
  stateFingerprint:fingerprint(state),traceFingerprint:fingerprint(observed),saveBytes:Buffer.byteLength(JSON.stringify(state)),
  replayVerified:true,completedSessions:observed.sessions,...stats};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const o={npcs:50,social:'both',days:7,interval:5},seen=new Set();
 for(const arg of process.argv.slice(2)){
  const m=/^--(npcs|social|days|interval)=(.+)$/.exec(arg);assert(m,'Invalid occupancy argument: '+arg);
  const [,key,value]=m;assert(!seen.has(key),'Duplicate argument');seen.add(key);
  if(key==='social'){assert(['on','off','both'].includes(value));o.social=value;}
  else{assert(/^\d+$/.test(value));o[key]=Number(value);}
 }
 console.log('OCCUPANCY_ENV '+JSON.stringify({...o,node:process.version,cpuModel:cpus()[0]?.model,method:'committed-state samples; not exact continuous peaks or enforced admission'}));
 for(const social of o.social==='both'?[false,true]:[o.social==='on']){
  const {venues,...summary}=auditDistrictOccupancy({...o,social});
  console.log('OCCUPANCY_SUMMARY '+JSON.stringify(summary));
  for(const venue of venues)console.log('OCCUPANCY_VENUE '+JSON.stringify({npcs:o.npcs,social,days:o.days,interval:o.interval,...venue}));
 }
}

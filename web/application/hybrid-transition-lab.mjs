// #38 H3a: transaction-local representation transition laboratory.
// Exactly one authoritative representation per registered individual.
// Experimental indexed NPC-to-NPC reservations; no integrated player world
// or persistent registry.
// Default exact-continuity mode rejects skill practice. Opt-in reduced
// mode models actual exposure with a calibrated approximation.
import {validMinute,MINUTES_PER_WEEK} from '../domain/clock.mjs';
import {advanceIdleLearningMinutes} from '../domain/learning.mjs';
import {validateMinuteGame,executeMinuteCommand,minuteActivities,minuteDurations,prepareHybridNpcPair,advanceHybridNpcPair} from './minute-engine.mjs';
import {compactRoutineResident,advanceCompactRoutines,actorView} from './compact-routine.mjs';
import {createNpcSpatialIndex,npcSpatialAnchor} from './npc-spatial-index.mjs';
import {activePopulationIds,npcActor} from './minute-population.mjs';
import {npcSocialSessions,npcSocialHistories} from '../domain/npc-social-state.mjs';
import {npcSocialRules,openNpcEncounter,completeNpcEncounter} from './npc-social.mjs';
import {applyNpcContact} from './world-relationships.mjs';
import {proposeIndexedNpcEncounters} from './hybrid-npc-social.mjs';
import {samePosition} from '../domain/walking.mjs';
import {createCompactAgendaPool} from './compact-agenda.mjs';
import {quietSleepDescriptor,quietSleepMinute,deferQuietSleep as deferSleep,quietSleepReport,materializeQuietSleep} from './quiet-compact-sleep.mjs';
import {quietWorkDescriptor,quietWorkMinute,deferQuietWork as deferWork,materializeQuietWork} from './quiet-compact-work.mjs';
const materializeQuiet=e=>materializeQuietWork(materializeQuietSleep(e));
const projected=new Set(['timeline','place','week','servedSlot','mobility','needs','moneyCents','payrollRemainder',
 'residenceUnit','workplace','studyPlace','socialPlace','trainingPlace']);
const continuityKeys=new Set(['version','food','modules','skills','memory','idle','event','seen','log','automaticHydration']);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const clone=structuredClone;
function detailedAllowed(actor){
 return actor&&Object.keys(actor).every(k=>projected.has(k)||continuityKeys.has(k))&&
  Object.keys(actor.timeline??{}).length===2&&Object.hasOwn(actor.timeline,'minute')&&Object.hasOwn(actor.timeline,'activity');
}
function promoteEntry(entry,pool){
 if(entry.kind==='detailed')return clone(entry.actor);
 const {record,continuity,idleElapsed}=materializeQuiet(entry);
 const actor={...clone(continuity),...clone(record.sites),timeline:{minute:record.minute,activity:clone(record.activity)},
  place:record.place,week:clone(pool.template(record.agendaId).week),servedSlot:record.servedSlot,
  mobility:{version:1,position:clone(record.position)},needs:clone(record.needs),
  moneyCents:record.moneyCents,payrollRemainder:record.payrollRemainder};
 // Preserve exact existing recurrence for intervals with no skill
 // exposure. Never manufacture past practice or change the profile.
 if(actor.modules.learning){
  let remaining=idleElapsed;
  while(remaining>0){
   const n=Math.min(remaining,MINUTES_PER_WEEK);Object.assign(actor,advanceIdleLearningMinutes(actor,n));remaining-=n;
  }
 }
 validateMinuteGame(actor);return actor;
}
const entryMinute=e=>e.kind==='detailed'?e.actor.timeline.minute:e.workLease?quietWorkMinute(e):quietSleepMinute(e);
const entryLod=e=>e.kind==='detailed'?1:e.lod;
const geometry=e=>e.kind==='detailed'?{timeline:e.actor.timeline,place:e.actor.place,mobility:{position:e.actor.mobility.position}}:
 {timeline:{minute:entryMinute(e),activity:e.record.activity},place:e.record.place,mobility:{position:e.record.position}};
function sameGeometry(a,b){
 if(a.place!==b.place||!samePosition(a.mobility.position,b.mobility.position))return false;
 const x=a.timeline.activity,y=b.timeline.activity;
 if(x?.id!=='travel'&&y?.id!=='travel')return true;
 return x?.id==='travel'&&y?.id==='travel'&&x.start===y.start&&x.end===y.end&&
  JSON.stringify(x.route)===JSON.stringify(y.route);
}
function demotedEntry(id,actor,pool,lod){
 check(detailedAllowed(actor),'HYBRID_UNSUPPORTED_DETAIL');
 const record=compactRoutineResident(id,actor,pool,minuteActivities);
 if(!record)return null;
 const continuity=clone(Object.fromEntries(Object.entries(actor).filter(([k])=>continuityKeys.has(k))));
 return {kind:'compact',lod,record,continuity,idleElapsed:0};
}
function normalizedDetailReport(r){
 const ledger={};
 for(const e of r.receipts)ledger[e.reason]=(BigInt(ledger[e.reason]??'0')+BigInt(e.deltaCents)).toString();
 return {elapsed:r.elapsed,paid:r.paid,walkedMeters:r.travelMeters.walk,automaticWaterMinutes:r.automaticWaterMinutes??0,
  agendaDecisions:r.decisions.length,activityMinutes:{...r.activityMinutes},ledger};
}
export function createHybridTransitionLab({learningMode='exact',deferQuietSleep=false,deferQuietWork=false}={}){
 check(['exact','reduced'].includes(learningMode),'INVALID_HYBRID_LEARNING_MODE');
 check(typeof deferQuietSleep==='boolean'&&(!deferQuietSleep||learningMode==='reduced'),'INVALID_QUIET_SLEEP_MODE');
 check(typeof deferQuietWork==='boolean'&&(!deferQuietWork||learningMode==='reduced'),'INVALID_QUIET_WORK_MODE');
 const entries=new Map(),pins=new Set();
 let pool=createCompactAgendaPool(minuteDurations),indexed=null;
 const pinned=id=>pins.has(id)||!!indexed?.reserved.has(id);
 function get(id){const e=entries.get(id);check(e,'UNKNOWN_HYBRID_RESIDENT');return e;}
 function promote(id){
  const e=get(id),actor=promoteEntry(e,pool);
  entries.set(id,{kind:'detailed',actor});return clone(actor);
 }
 function stageCompact(compact,until){
  const staged=new Map(),reports=new Map(),metrics={residentCount:compact.length,frontierDispatches:0};
  if(learningMode==='reduced')metrics.learning={spans:0,blocks:0,exactPracticeMinutes:0,practicedMinutes:0};
  let ready=compact;
  if(indexed&&(deferQuietSleep||deferQuietWork)){
   const descriptor=deferQuietSleep?quietSleepDescriptor(minuteActivities.sleep):null;
   const paidDescriptor=deferQuietWork?quietWorkDescriptor(minuteActivities.work):null;
   const counters=()=>({starts:0,deferredSlices:0,deferredMinutes:0,settlements:0,settledMinutes:0,pending:0});
   const quiet=deferQuietSleep?(metrics.quietSleep=counters()):null;
   const paid=deferQuietWork?(metrics.quietWork=counters()):null;
   ready=[];
   for(const [id,e] of compact){
    const from=entryMinute(e),next=quiet&&!e.workLease?deferSleep(e,until,descriptor,npcSocialRules.interval):null;
    if(next){
     if(!e.sleepLease)quiet.starts++;
     quiet.deferredSlices++;quiet.deferredMinutes+=until-from;quiet.pending++;
     staged.set(id,next);reports.set(id,quietSleepReport(until-from));continue;
    }
    const work=paid?deferWork(e,until,paidDescriptor,npcSocialRules.interval):null;
    if(work){
     if(!e.workLease)paid.starts++;
     paid.deferredSlices++;paid.deferredMinutes+=until-from;paid.pending++;
     staged.set(id,work.entry);reports.set(id,work.report);continue;
    }
    const current=materializeQuiet(e);
    if(e.sleepLease){quiet.settlements++;quiet.settledMinutes+=from-e.record.minute;}
    if(e.workLease){paid.settlements++;paid.settledMinutes+=from-e.record.minute;}
    ready.push([id,current]);
   }
  }
  const sources=new Map(ready);
  for(const hydration of [false,true]){
   const group=ready.filter(([,e])=>(e.continuity.automaticHydration===true)===hydration);
   if(!group.length)continue;
   const learningById=learningMode==='reduced'?new Map(group.filter(([,e])=>e.continuity.modules.learning)
    .map(([id,e])=>[id,e.continuity])):null;
   const out=advanceCompactRoutines(group.map(([,e])=>e.record),pool,minuteActivities,minuteDurations,until,
    {automaticHydration:hydration,learningById});
   metrics.frontierDispatches+=out.metrics.frontierDispatches;
   if(out.metrics.learning)for(const k of Object.keys(metrics.learning))metrics.learning[k]+=out.metrics.learning[k];
   for(const record of out.residents){
    const old=sources.get(record.id),report=out.reports[record.id];
    if(learningMode==='exact'&&old.continuity.modules.learning)
     check(!Object.entries(report.activityMinutes).some(([id,n])=>n>0&&minuteActivities[id]?.skill),'HYBRID_LEARNING_DETAIL_REQUIRED');
    const idleElapsed=old.idleElapsed+(learningMode==='exact'&&old.continuity.modules.learning?report.elapsed:0);
    check(Number.isSafeInteger(idleElapsed)&&idleElapsed<=record.minute,'INVALID_HYBRID_LEARNING_ANCHOR');
    const continuity=out.learning?.[record.id]?{...old.continuity,...out.learning[record.id]}:old.continuity;
    // Commit the evolved learning capsule together with its clock.
    staged.set(record.id,{...old,record,continuity,idleElapsed});reports.set(record.id,report);
   }
  }
  check(staged.size===compact.length,'HYBRID_POPULATION_CONSERVATION');
  return {staged,reports,metrics};
 }
 function publish(staged){for(const [id,e] of staged)entries.set(id,e);}
 function stageHybrid(until,reservedResults=new Map()){
  const all=[...entries.entries()];
  check(all.length>0&&validMinute(until),'INVALID_HYBRID_WINDOW');
  const from=entryMinute(all[0][1]);
  check(all.every(([,e])=>entryMinute(e)===from)&&until>from&&until-from<=MINUTES_PER_WEEK,'INVALID_HYBRID_WINDOW');
  const compact=all.filter(([,e])=>e.kind==='compact');
  const {staged,reports,metrics}=stageCompact(compact,until),detailedReports=new Map();
  for(const [id,e] of all){
   if(e.kind==='compact'){check(!reservedResults.has(id),'HYBRID_SOCIAL_DETAIL_REQUIRED');continue;}
   const r=reservedResults.get(id)??executeMinuteCommand(e.actor,{type:'routine.advance',minutes:until-from});
   check(r.ok,'HYBRID_DETAIL_ADVANCE_FAILED:'+id+':'+r.code);
   check(r.elapsed===until-from&&r.state.timeline.minute===until,'HYBRID_DETAIL_INTERRUPTED:'+id+':'+r.code);
   const {state,...report}=r;
   staged.set(id,{kind:'detailed',actor:state});reports.set(id,normalizedDetailReport(r));
   detailedReports.set(id,clone(report));
  }
  check(staged.size===all.length&&reports.size===all.length&&[...staged.values()].every(e=>entryMinute(e)===until),
   'HYBRID_POPULATION_CONSERVATION');
  const result={minute:until,reports:Object.fromEntries(all.map(([id])=>[id,reports.get(id)])),
   detailedReports:Object.fromEntries(detailedReports),metrics:{...metrics,residentCount:all.length,
    detailedCount:all.length-compact.length,compactCount:compact.length}};
  return {all,staged,reports,result};
 }
 return Object.freeze({
  get size(){return entries.size;},
  get templateCount(){return pool.size;},
  register(id,actor){
   check(!indexed,'HYBRID_SOCIAL_FIXED_ROSTER');
   check(typeof id==='string'&&id.length>0&&id.length<=128&&id!=='p'&&!entries.has(id),'INVALID_HYBRID_RESIDENT');
   const a=clone(actor);validateMinuteGame(a);
   check(detailedAllowed(a),'HYBRID_UNSUPPORTED_DETAIL');
   entries.set(id,{kind:'detailed',actor:a});
  },
  view(id){
   const e=get(id);
   return e.kind==='detailed'?{id,lod:1,pinned:pinned(id),actor:clone(e.actor)}:
    {id,lod:e.lod,pinned:false,record:clone(materializeQuiet(e).record),idleElapsed:e.idleElapsed};
  },
  // Detached diagnostic read, without changing authoritative LOD.
  readActor(id){return promoteEntry(get(id),pool);},
  // Location-only read: never materialize learning or clone an agenda.
  spatialActor(id){return clone(geometry(get(id)));},
  // Diagnostic representation size only; no supported save loader.
  inspectRepresentations(){
   return clone({learningMode,agenda:pool.encodedSnapshot(),pins:[...pins],
    residents:[...entries].map(([id,e])=>({id,...e}))});
  },
  demote(id,lod=3){
   const e=get(id);
   check(e.kind==='detailed'&&[2,3].includes(lod)&&!pinned(id),'HYBRID_DEMOTION_BLOCKED');
   const next=demotedEntry(id,e.actor,pool,lod);
   check(next,'HYBRID_DETAILED_REQUIRED');
   entries.set(id,next);
   return this.view(id);
  },
  promote,
  pin(id){
   // An external observer/dependency must see an exact detailed state
   // first. The pin is applied only after successful materialization.
   const actor=promote(id);pins.add(id);return actor;
  },
  unpin(id){get(id);return pins.delete(id);},
  // Apply a fully reconciled policy at a common committed boundary.
  // The actual representation can conservatively stay detailed if a
  // requested demotion is blocked. Never mislabel that actor as compact.
  applyDetailPlan(plan){
   check(plan&&validMinute(plan.minute)&&Array.isArray(plan.lod0)&&plan.lod0.length===1&&plan.lod0[0]==='p'&&
    Array.isArray(plan.lod4)&&plan.lod4.length===0,'INVALID_HYBRID_DETAIL_PLAN');
   const targets=new Map();
   for(const lod of [1,2,3]){
    check(Array.isArray(plan['lod'+lod]),'INVALID_HYBRID_DETAIL_PLAN');
    for(const id of plan['lod'+lod]){
     check(entries.has(id)&&!targets.has(id),'INVALID_HYBRID_DETAIL_PLAN');targets.set(id,lod);
    }
   }
   check(targets.size===entries.size&&[...entries.values()].every(e=>entryMinute(e)===plan.minute),'INVALID_HYBRID_DETAIL_BOUNDARY');
   const staged=new Map(),transitions=[],blocked=[];
   let stagedPool=pool;
   function writablePool(){
    if(stagedPool===pool){
     // Stage immutable template additions too. No visible partial cache
     // growth if a later conversion fails. Lab only; optimize after QA.
     stagedPool=createCompactAgendaPool(minuteDurations);
     for(const {id} of pool.encodedSnapshot().templates)
      check(stagedPool.intern(pool.template(id).week)===id,'HYBRID_TEMPLATE_CONSERVATION');
    }
    return stagedPool;
   }
   for(const [id,e] of entries){
    const lod=targets.get(id),from=entryLod(e);let next=e;
    if(lod===1&&e.kind==='compact')next={kind:'detailed',actor:promoteEntry(e,pool)};
    else if(lod!==1&&e.kind==='detailed'){
     if(pinned(id))blocked.push({id,requested:lod,actual:1,reason:'pinned'});
     else{
      const compact=demotedEntry(id,e.actor,writablePool(),lod);
      if(compact)next=compact;
      else blocked.push({id,requested:lod,actual:1,reason:'unsupported-detail'});
     }
    }else if(lod!==1&&e.kind==='compact'&&lod!==e.lod)next={...e,lod};
    staged.set(id,next);
    if(from!==entryLod(next))transitions.push({id,from,to:entryLod(next)});
   }
   pool=stagedPool;publish(staged);
   const actual={lod0:['p'],lod1:[],lod2:[],lod3:[],lod4:[]};
   for(const [id,e] of entries)actual['lod'+entryLod(e)].push(id);
   return {minute:plan.minute,...actual,transitions,blocked};
  },
  advanceCompact(until){
   check(!indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   check(validMinute(until),'INVALID_HYBRID_WINDOW');
   const compact=[...entries.entries()].filter(([,e])=>e.kind==='compact');
   check(compact.length>0,'EMPTY_HYBRID_COHORT');
   const from=compact[0][1].record.minute;
   check(compact.every(([,e])=>e.record.minute===from)&&until>=from&&until-from<=MINUTES_PER_WEEK,'INVALID_HYBRID_WINDOW');
   const {staged,reports,metrics}=stageCompact(compact,until);
   publish(staged);return {minute:until,reports:Object.fromEntries(reports),metrics};
  },
  advanceHybrid(until){
   check(!indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   const {staged,result}=stageHybrid(until);
   publish(staged);return result;
  },
  // Seed from a committed fresh canonical world, not a second invented
  // population. This first laboratory supports fixed roster, NPC-to-NPC
  // social policy, and no active/past player encounter or invitation.
  enableIndexedSocial(world){
   check(!indexed&&entries.size===0&&learningMode==='reduced','INVALID_HYBRID_SOCIAL_INITIALIZATION');
   validateMinuteGame(world);
   const minute=world.timeline.minute,p=world.npcSocial;
   check(p?.enabled&&p.startedAt===minute&&minute%npcSocialRules.interval===0&&
    npcSocialSessions(p).length===0&&npcSocialHistories(p).length===0&&world.relationships&&
    !world.encounters?.active&&Object.keys(world.encounters?.history??{}).length===0&&
    !world.initiative?.enabled&&!world.initiative?.pending&&!world.event,'HYBRID_SOCIAL_FRESH_WORLD_REQUIRED');
   const ids=activePopulationIds(world.population),initial=new Map(),order=new Map(ids.map((id,i)=>[id,i]));
   check(ids.length>=2,'INVALID_HYBRID_SOCIAL_INITIALIZATION');
   for(const id of ids){
    const actor={...clone(npcActor(world,id)),automaticHydration:world.automaticHydration===true};
    validateMinuteGame(actor);check(detailedAllowed(actor),'HYBRID_UNSUPPORTED_DETAIL');
    initial.set(id,{kind:'detailed',actor});
   }
   const spatial=createNpcSpatialIndex(minute,ids.map(id=>npcSpatialAnchor(id,geometry(initial.get(id)),order.get(id))));
   indexed={spatial,order,policy:clone(p),relationships:clone(world.relationships),reserved:new Set()};
   publish(initial);
   return this.socialView();
  },
  socialView(){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   const {spatial,policy,relationships,reserved}=indexed;
   return clone({minute:spatial.minute,policy,relationships,reserved:[...reserved],spatial:spatial.metrics(),nextArrival:spatial.nextArrival});
  },
  indexedContacts(observer,home){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');return indexed.spatial.query(observer,home);
  },
  // Fixed canonical 15-minute consent boundaries in this cut. All
  // resident advances, geometry updates, completed histories and new
  // reservations are staged before publishing; no player is advanced.
  advanceIndexedSocial(until){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   const {spatial,order}=indexed,from=spatial.minute;
   check(validMinute(until)&&until===from+npcSocialRules.interval,'INVALID_HYBRID_SOCIAL_WINDOW');
   let policy=indexed.policy,relationships=indexed.relationships;
   const reservedResults=new Map(),completed=[];
   for(const session of npcSocialSessions(policy).sort((a,b)=>a.end-b.end)){
    const pair=session.participants.map(id=>{
     const e=get(id);check(e.kind==='detailed','HYBRID_SOCIAL_DETAIL_REQUIRED');return e.actor;
    });
    const results=advanceHybridNpcPair(session,pair,until);
    session.participants.forEach((id,i)=>{
     check(!reservedResults.has(id),'DUPLICATE_HYBRID_RESERVATION');reservedResults.set(id,results[i]);
    });
    policy=completeNpcEncounter(policy,session);relationships=applyNpcContact(relationships,session);
    completed.push({...session,minutes:session.end-session.start});
   }
   const {all,staged,result}=stageHybrid(until,reservedResults),changed=[];
   // Derive geometry changes from the already staged dispatch results,
   // not an additional population materialization or oracle-world feed.
   for(const [id,old] of all){
    const a=geometry(old),b=geometry(staged.get(id));
    if(!sameGeometry(a,b))changed.push(npcSpatialAnchor(id,b,order.get(id)));
   }
   const next=spatial.reconcile(until,changed,()=>{
    const match=proposeIndexedNpcEncounters(spatial,policy,id=>{
     const e=staged.get(id);
     // Leased sleep/work are provably unavailable for exclusive leisure
     // conversation. No stale physiology escapes to other consumers.
     return e.kind==='detailed'?e.actor:(e.sleepLease||e.workLease)?null:actorView(e.record,pool);
    },order,minuteDurations),reserved=new Set(),promotions=[];
    for(const session of match.sessions){
     const pair=session.participants.map(id=>{
      check(!reserved.has(id),'DUPLICATE_HYBRID_RESERVATION');
      const e=staged.get(id);
      if(e.kind==='compact')promotions.push(id);
      return promoteEntry(e,pool);
     });
     const prepared=prepareHybridNpcPair(session,pair);
     session.participants.forEach((id,i)=>{
      staged.set(id,{kind:'detailed',actor:prepared[i]});reserved.add(id);
     });
     policy=openNpcEncounter(policy,session);
    }
    return {match,reserved,promotions};
   });
   publish(staged);indexed={...indexed,policy,relationships,reserved:next.reserved};
   return {...result,started:clone(next.match.sessions),completed:clone(completed),promotions:[...next.promotions],
    socialMetrics:{geometryChanges:changed.length,consentChecks:next.match.consentChecks,candidateChecks:next.match.candidateChecks,
     eligible:next.match.eligible,groups:next.match.groups}};
  }
 });
}

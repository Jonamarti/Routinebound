// #38 H3a: transaction-local representation transition laboratory.
// Exactly one authoritative representation per registered individual.
// Experimental indexed social reservations and opt-in owned player world.
// Persistence materializes canonical facts, not private registry internals.
// Default exact-continuity mode rejects skill practice. Opt-in reduced
// mode models actual exposure with a calibrated approximation.
import {validMinute,MINUTES_PER_WEEK,nextBoundary} from '../domain/clock.mjs';
import {bankStock} from '../domain/food-bank.mjs';
import {isFoodBlock} from '../domain/minute-food-plan.mjs';
import {advanceIdleLearningMinutes} from '../domain/learning.mjs';
import {validateMinuteGame,createHybridWorldValidator,loadMinuteGame,executeMinuteCommand,minuteActivities,minuteDurations,prepareHybridNpcPair,advanceHybridNpcPair,advanceHybridOwnedActor,advanceHybridPlayerPartner,advanceHybridPlayerPrefix,stageHybridNpcAidArrivals,emptyHybridAdvanceReport,mergeHybridAdvanceReport} from './minute-engine.mjs';
import {compactRoutineResident,advanceCompactRoutines,actorView} from './compact-routine.mjs';
import {createNpcSpatialIndex,npcSpatialAnchor} from './npc-spatial-index.mjs';
import {activePopulationIds,npcActor} from './minute-population.mjs';
import {npcSocialSessions,npcSocialHistories} from '../domain/npc-social-state.mjs';
import {npcSocialRules,openNpcEncounter,completeNpcEncounter} from './npc-social.mjs';
import {proposeInvitation,recordInvitation,nextInitiativeBoundary,invitationScanDue} from './social-initiative.mjs';
import {createWorldBoundaryPlan} from './event-queue.mjs';
import {applyNpcContact,applyWorldContact} from './world-relationships.mjs';
import {encounterState,closeEncounter} from './minute-encounters.mjs';
import {proposeIndexedNpcEncounters} from './hybrid-npc-social.mjs';
import {samePosition} from '../domain/walking.mjs';
import {npcIdentity,perceivedNpcName} from '../domain/npc-identities.mjs';
import {createCompactAgendaPool} from './compact-agenda.mjs';
import {createNpcDraftScope} from './npc-draft-scope.mjs';
import {aidActivityId,foodBankArrivals,nextFoodBankBoundary} from './food-bank-world.mjs';
import {advanceDetailedHybridAidVisitor,stageHybridFoodBankBoundary} from './hybrid-food-bank-stage.mjs';
import {hybridDetailPlan} from './hybrid-detail-policy.mjs';
import {quietSleepDescriptor,quietSleepMinute,deferQuietSleep as deferSleep,quietSleepReport,materializeQuietSleep} from './quiet-compact-sleep.mjs';
const projected=new Set(['timeline','place','week','servedSlot','mobility','needs','moneyCents','payrollRemainder','monthlyPayroll','npcFood',
 'residenceUnit','workplace','studyPlace','socialPlace','trainingPlace']);
const continuityKeys=new Set(['version','food','modules','skills','memory','idle','event','seen','log','automaticHydration']);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const clone=structuredClone;
// JSON domain facts, independent of property insertion order after reload.
function sameFact(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameFact(a[k],b[k]));
}
function reservedIds(policy,encounters){
 const ids=new Set(npcSocialSessions(policy).flatMap(s=>s.participants));
 if(encounters?.active){check(!ids.has(encounters.active.npcId),'DUPLICATE_HYBRID_RESERVATION');ids.add(encounters.active.npcId);}
 return ids;
}
function detailedAllowed(actor){
 return actor&&Object.keys(actor).every(k=>projected.has(k)||continuityKeys.has(k))&&
  Object.keys(actor.timeline??{}).length===2&&Object.hasOwn(actor.timeline,'minute')&&Object.hasOwn(actor.timeline,'activity');
}
// The same field assembly serves detached snapshots and private
// validation. Only the latter may borrow private immutable templates
// and records. It never becomes a response, save or command input.
function compactActorFields(record,continuity,week){
 return {...continuity,...record.sites,timeline:{minute:record.minute,activity:record.activity},
  place:record.place,week,servedSlot:record.servedSlot,
  mobility:{version:1,position:record.position},needs:record.needs,
  moneyCents:record.moneyCents,payrollRemainder:record.payrollRemainder,
  ...(Object.hasOwn(record,'monthlyPayroll')?{monthlyPayroll:record.monthlyPayroll}:{}),
  ...(Object.hasOwn(record,'npcFood')?{npcFood:record.npcFood}:{})};
}
function settleProjectedLearning(actor,idleElapsed){
 if(actor.modules.learning){
  let remaining=idleElapsed;
  while(remaining>0){
   const n=Math.min(remaining,MINUTES_PER_WEEK);Object.assign(actor,advanceIdleLearningMinutes(actor,n));remaining-=n;
  }
 }
 return actor;
}
function privateValidationActor(entry,pool){
 if(entry.kind==='detailed')return entry.actor;
 const {record,continuity,idleElapsed}=materializeQuietSleep(entry);
 return settleProjectedLearning(compactActorFields(record,continuity,pool.template(record.agendaId).week),idleElapsed);
}
function promoteEntry(entry,pool,batch=false,finalWorld=false){
 if(entry.kind==='detailed')return clone(entry.actor);
 const {record,continuity,idleElapsed}=materializeQuietSleep(entry);
 // Only a private world projection opts into one native clone of the
 // assembled actor instead of seven separate field clones. Clone EACH
 // actor independently: shared agenda templates must not become mutable
 // aliases between actors in a returned world. Keep validation unchanged.
 const week=pool.template(record.agendaId).week;
 const actor=finalWorld?clone(compactActorFields(record,continuity,null)):
  batch?clone(compactActorFields(record,continuity,week)):
  {...clone(continuity),...clone(record.sites),timeline:{minute:record.minute,activity:clone(record.activity)},
  place:record.place,week:clone(pool.template(record.agendaId).week),servedSlot:record.servedSlot,
  mobility:{version:1,position:clone(record.position)},needs:clone(record.needs),
  moneyCents:record.moneyCents,payrollRemainder:record.payrollRemainder,
  ...(Object.hasOwn(record,'monthlyPayroll')?{monthlyPayroll:clone(record.monthlyPayroll)}:{}),
  ...(Object.hasOwn(record,'npcFood')?{npcFood:clone(record.npcFood)}:{})};
 // Pool weeks are immutable validated 7x24 arrays of primitive strings.
 // Copy each row independently, retaining detached mutable save/response
 // weeks. No other actor component can alias this pool-owned template.
 if(finalWorld)actor.week=week.map(day=>[...day]);
 // Preserve exact existing recurrence for intervals with no skill
 // exposure. Never manufacture past practice or change the profile.
 settleProjectedLearning(actor,idleElapsed);
 // The compact record's final owning world is validated in full BEFORE
 // publication. All other reads and actual promotions keep standalone
 // validation, including the records inspected for player consent.
 if(!finalWorld)validateMinuteGame(actor);
 return actor;
}
const entryMinute=e=>e.kind==='detailed'?e.actor.timeline.minute:quietSleepMinute(e);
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
// Deferred quiet sleep cannot earn or pay wages. Its anchored pending
// balance is therefore authoritative even before time materialization.
function assertPayrollConservation(before,after,report){
 const payroll=e=>e.kind==='detailed'?e.actor.monthlyPayroll:e.record.monthlyPayroll;
 const a=payroll(before),b=payroll(after);
 check(!!a===!!b,'HYBRID_PAYROLL_POLICY_CHANGED');
 if(!b)return;
 const p=report.payroll??{accruedCents:'0',paidCents:'0'};
 check(BigInt(b.pendingCents)-BigInt(a.pendingCents)===BigInt(p.accruedCents)-BigInt(p.paidCents)&&
  BigInt(report.ledger['payroll.payment']??'0')===BigInt(p.paidCents),'HYBRID_PAYROLL_CONSERVATION');
}
function normalizedDetailReport(r){
 const ledger={};
 for(const e of r.receipts)ledger[e.reason]=(BigInt(ledger[e.reason]??'0')+BigInt(e.deltaCents)).toString();
 return {elapsed:r.elapsed,paid:r.paid,walkedMeters:r.travelMeters.walk,automaticWaterMinutes:r.automaticWaterMinutes??0,
  agendaDecisions:r.decisions.length,activityMinutes:{...r.activityMinutes},ledger,
  ...(r.state.monthlyPayroll?{payroll:{accruedCents:(r.payrollAccruals??[]).reduce((n,x)=>n+BigInt(x.amountCents),0n).toString(),
   paidCents:(r.payrollPayments??[]).reduce((n,x)=>n+BigInt(x.amountCents),0n).toString()}}:{})};
}
// The owned-player factory is opt-in and returns a restricted surface.
// The NPC-only benchmark and existing external shadow seam remain intact.
export function createHybridPlayerTransactionLab(world,options={}){
 check(world&&typeof world==='object','INVALID_HYBRID_PLAYER_SNAPSHOT');
 return createHybridTransitionLab({learningMode:'reduced',...options,ownedWorld:world,restoreOwned:false});
}
// I3a: the supported portable save is the existing minute-lab-2 world,
// not a diagnostic representation dump. Reentry starts a new detailed
// epoch at the same committed minute; no invisible time or receipt.
export function loadHybridPlayerTransactionLab(raw,options={}){
 check(typeof raw==='string','INVALID_HYBRID_CANONICAL_SAVE');
 const world=loadMinuteGame(raw);
 return createHybridTransitionLab({learningMode:'reduced',...options,ownedWorld:world,restoreOwned:true});
}
export function createHybridTransitionLab({learningMode='exact',deferQuietSleep=false,reuseDetailedDrafts=false,ownedWorld=null,restoreOwned=false,reuseOwnedProjection=true,batchOwnedProjection=false,profileOwned=false,leanOwnedProjection=false,cacheOwnedValidation=false,experimentalOwnedAid=false}={}){
 check(['exact','reduced'].includes(learningMode),'INVALID_HYBRID_LEARNING_MODE');
 check(typeof deferQuietSleep==='boolean'&&(!deferQuietSleep||learningMode==='reduced'),'INVALID_QUIET_SLEEP_MODE');
 check(typeof reuseDetailedDrafts==='boolean','INVALID_HYBRID_DRAFT_MODE');
 check(typeof reuseOwnedProjection==='boolean','INVALID_HYBRID_PROJECTION_MODE');
 check(typeof batchOwnedProjection==='boolean'&&typeof profileOwned==='boolean'&&typeof leanOwnedProjection==='boolean'&&typeof cacheOwnedValidation==='boolean','INVALID_HYBRID_PROFILE_MODE');
 // This scope owns no simulation state, only proofs of immutable facts.
 // It is safe across rejected private forks: no dynamic facts are cached.
 const validateObservedWorld=cacheOwnedValidation?createHybridWorldValidator():validateMinuteGame;
 let detailedDraftScope=reuseDetailedDrafts?createNpcDraftScope({freezeOwnedWeeks:true}):null;
 let entries=new Map();const pins=new Set();
 let pool=createCompactAgendaPool(minuteDurations),indexed=null,owned=null,activeProfile=null;
 // Timings are optional command-local diagnostics, not world facts. No
 // callbacks escape the transaction; exceptions clear the profiler too.
 function timed(phase,fn){
  if(activeProfile===null)return fn();
  const t=performance.now();
  try{return fn();}finally{activeProfile[phase]=(activeProfile[phase]??0)+performance.now()-t;}
 }
 function profileExecute(...args){
  check(activeProfile===null,'INVALID_HYBRID_PROFILE_MODE');
  activeProfile={};const started=performance.now();
  try{
   const r=executeOwned(...args),wallMs=performance.now()-started,phases=activeProfile;
   return {...r,ownedProfile:{wallMs,phases,unattributedMs:Math.max(0,wallMs-Object.values(phases).reduce((a,b)=>a+b,0))}};
  }finally{activeProfile=null;}
 }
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
  if(indexed&&deferQuietSleep){
   const descriptor=quietSleepDescriptor(minuteActivities.sleep);
   const quiet={starts:0,deferredSlices:0,deferredMinutes:0,settlements:0,settledMinutes:0,pending:0};
   metrics.quietSleep=quiet;ready=[];
   for(const [id,e] of compact){
    const from=entryMinute(e),next=until-from===npcSocialRules.interval?
     deferSleep(e,until,descriptor,npcSocialRules.interval):null;
    if(next){
     if(!e.sleepLease)quiet.starts++;
     quiet.deferredSlices++;quiet.deferredMinutes+=until-from;quiet.pending++;
     staged.set(id,next);reports.set(id,quietSleepReport(until-from));continue;
    }
    const current=materializeQuietSleep(e);
    if(e.sleepLease){quiet.settlements++;quiet.settledMinutes+=from-e.record.minute;}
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
  const draftStats=detailedDraftScope?{npcFullDraftClones:0,npcDetachedWeekDraftClones:0,npcGuardedDraftClones:0,
   npcGuardedDraftFallbacks:0,npcDenseWeekChecks:0,npcDenseWeekCacheHits:0}:null;
  for(const [id,e] of all){
   if(e.kind==='compact'){check(!reservedResults.has(id),'HYBRID_SOCIAL_DETAIL_REQUIRED');continue;}
   const r=reservedResults.get(id)??(detailedDraftScope&&indexed
     ?advanceHybridOwnedActor(e.actor,until-from,detailedDraftScope,draftStats)
     :executeMinuteCommand(e.actor,{type:'routine.advance',minutes:until-from}));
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
    detailedCount:all.length-compact.length,compactCount:compact.length,...(draftStats&&indexed?{detailedDrafts:draftStats}:{})}};
  return {all,staged,reports,result};
 }
 const api=Object.freeze({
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
    {id,lod:e.lod,pinned:false,record:clone(materializeQuietSleep(e).record),idleElapsed:e.idleElapsed};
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
   initializeIndexed(world,false);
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
  playerEncounterView(){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');return clone(encounterState(indexed));
  },
  // I2a: run zero-time encounter commands on a detached canonical
  // projection made FROM the registry. Never import oracle actor records.
  // This intentionally expensive shadow adapter is not the final I2 commit.
  applyIndexedPlayerCommand(world,command){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   const from=indexed.spatial.minute,active=indexed.encounters?.active;
   check(world?.timeline?.minute===from&&world.population&&sameFact(world.npcSocial,indexed.policy)&&
    sameFact(world.relationships,indexed.relationships)&&sameFact(encounterState(world),encounterState(indexed)),
    'INVALID_HYBRID_PLAYER_SNAPSHOT');
   const type=command?.type;
   check(['encounter.start','encounter.cancel','initiative.respond'].includes(type)||
    active&&(type==='activity.cancel'||type==='secondary.cancel'&&active.mode==='secondary'),'HYBRID_PLAYER_COMMAND_UNSUPPORTED');
   const ids=[...indexed.order.keys()];
   check(sameFact(activePopulationIds(world.population),ids),'HYBRID_ROSTER_CHANGED');
   const {player,metadata}=splitWorld(world);
   const candidate=projectWorld(player,metadata,entries,indexed.policy,indexed.relationships,indexed.encounters);
   const tx=stagePlayerCommand(candidate,command);
   if(tx.response.ok){publish(tx.staged);indexed=tx.nextIndexed;}
   return tx.response;
  },
  // Preserve the original fixed-window benchmark contract. Callers that
  // follow a player transaction must use the explicit shadow seam below.
  advanceIndexedSocial(until){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   const from=indexed.spatial.minute;
   check(!indexed.encounters?.active&&validMinute(until)&&from%npcSocialRules.interval===0&&until===from+npcSocialRules.interval,'INVALID_HYBRID_SOCIAL_WINDOW');
   return advanceIndexed(until,true);
  },
  // I1b: the canonical caller supplies ONLY the effective player prefix
  // and stop disposition. Never seed actor state from the reference result.
  // This is a shadow API, not a production command or save contract.
  advanceIndexedBoundary(playerResult){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   const from=indexed.spatial.minute,s=playerResult?.state,until=s?.timeline?.minute,elapsed=playerResult?.elapsed;
   check(playerResult?.ok===true&&validMinute(until)&&Number.isSafeInteger(elapsed)&&elapsed>=0&&until-from===elapsed,
    'INVALID_HYBRID_PLAYER_BOUNDARY');
   const active=indexed.encounters?.active;
   const expected=active&&until>=active.end?closeEncounter(indexed.encounters,active.end):encounterState(indexed);
   check(sameFact(encounterState(s),expected),'HYBRID_PLAYER_ENCOUNTER_UNSUPPORTED');
   if(elapsed===0)return {minute:from,reports:{},detailedReports:{},started:[],completed:[],promotions:[],
    metrics:{residentCount:entries.size,detailedCount:0,compactCount:0},
    socialMetrics:{geometryChanges:0,consentChecks:0,candidateChecks:0,eligible:0,groups:0}};
   const allowMatching=!s.event&&!s.initiative?.pending&&!['EVENT_PENDING','INVITATION_PENDING','CLOCK_HORIZON'].includes(playerResult.code)&&!isFoodBlock(playerResult.code);
   return advanceIndexed(until,allowMatching,playerResult);
  }
 });
 // The only authoritative player copy in owned mode excludes all NPC
 // records. The registry and agenda pool retain their own representations.
 if(ownedWorld===null)return api;
 const seed=clone(ownedWorld);
 if(!restoreOwned)check(!Object.hasOwn(seed,'initiative'),'HYBRID_OWNED_INITIATIVE_UNSUPPORTED');
 initializeIndexed(seed,restoreOwned);
 owned=splitWorld(seed);
 // All reads and commands are retired after a successful ownership
 // transfer. Returning a detached snapshot alone never transfers ownership.
 const guard=fn=>(...args)=>{requireOwner();return fn(...args);};
 return Object.freeze({
  execute:guard((command,options)=>(profileOwned?profileExecute:executeOwned)(command,options,false)),
  executeObserved:guard((command,options)=>publicObservedResult((profileOwned?profileExecute:executeOwned)(command,options,true))),
  observe:guard(ownedObservation),
  reconcilePlayerDetail:guard(()=>{check(!owned.foodBank,'HYBRID_AID_OWNED_SCOPE');return reconcilePlayerDetail();}),
  snapshot:guard(ownedSnapshot),
  saveCanonical:guard(saveCanonical),
  handoffCanonical:guard(handoffCanonical),
  fallbackCanonical:guard(fallbackCanonical),
  view:guard(api.view),
  socialView:guard(api.socialView),
  playerEncounterView:guard(api.playerEncounterView),
  inspectRepresentations:guard(api.inspectRepresentations),
  applyDetailPlan:guard((...args)=>{check(!owned.foodBank,'HYBRID_AID_OWNED_SCOPE');return api.applyDetailPlan(...args);})
 });

 function initializeIndexed(world,restore){
  check(!indexed&&entries.size===0&&learningMode==='reduced','INVALID_HYBRID_SOCIAL_INITIALIZATION');
  validateMinuteGame(world);
  // The world-owned institution is not an actor field. Until the indexed
  // owner explicitly enters this restricted restore-only lab, reject it.
  check(!Object.hasOwn(world,'foodBank')||experimentalOwnedAid===true&&restore,'HYBRID_FOOD_BANK_UNSUPPORTED');
  if(world.foodBank)check(!world.initiative?.enabled&&!world.initiative?.pending&&!world.encounters?.active&&
   !npcSocialSessions(world.npcSocial).length&&!world.event,'HYBRID_AID_OWNED_SCOPE');
  const minute=world.timeline.minute,p=world.npcSocial;
  check(world.population&&world.relationships&&p?.enabled,
   restore?'HYBRID_CANONICAL_REENTRY_UNSUPPORTED':'HYBRID_SOCIAL_FRESH_WORLD_REQUIRED');
  if(!restore)check(p.startedAt===minute&&minute%npcSocialRules.interval===0&&
   npcSocialSessions(p).length===0&&npcSocialHistories(p).length===0&&
   !world.encounters?.active&&Object.keys(world.encounters?.history??{}).length===0&&
   !world.initiative?.enabled&&!world.initiative?.pending&&!world.event,'HYBRID_SOCIAL_FRESH_WORLD_REQUIRED');
  const ids=activePopulationIds(world.population),initial=new Map(),order=new Map(ids.map((id,i)=>[id,i]));
  check(ids.length>=2,'INVALID_HYBRID_SOCIAL_INITIALIZATION');
  const reserved=reservedIds(p,world.encounters);
  for(const id of ids){
   const actor={...clone(npcActor(world,id)),automaticHydration:world.automaticHydration===true};
   // A reserved partner is not a standalone save. The owning canonical
   // world above has already validated each actor and shared reservation.
   if(!reserved.has(id)&&!(world.foodBank&&actor.timeline.activity?.id===aidActivityId))validateMinuteGame(actor);
   check(detailedAllowed(actor),'HYBRID_UNSUPPORTED_DETAIL');
   initial.set(id,{kind:'detailed',actor});
  }
  const spatial=createNpcSpatialIndex(minute,ids.map(id=>npcSpatialAnchor(id,geometry(initial.get(id)),order.get(id))));
  indexed={spatial,order,policy:clone(p),relationships:clone(world.relationships),encounters:clone(world.encounters),reserved};
  publish(initial);
 }
 function requireOwner(){
  check(owned!==null&&indexed!==null,'HYBRID_OWNER_RETIRED');
 }
 // Reuse the canonical version and validator. Verify the serialization
 // round trip rather than silently dropping a fact not representable in JSON.
 function saveCanonical(){
  const s=ownedSnapshot(),raw=JSON.stringify(s);
  check(sameFact(loadMinuteGame(raw),s),'HYBRID_CANONICAL_SAVE_LOSS');
  return raw;
 }
 function retireOwner(){
  owned=null;indexed=null;entries=new Map();pool=null;detailedDraftScope=null;
 }
 function handoffCanonical(){
  const world=loadMinuteGame(saveCanonical());
  retireOwner();return world;
 }
 // Only explicitly known out-of-scope commands may switch engines.
 // No catch-and-retry on hybrid failures, no execution against a stale
 // saved copy. A canonical rejection leaves the hybrid owner untouched.
 function fallbackCanonical(command,{failBeforeCommit=false}={}){
  check(!owned.foodBank,'HYBRID_AID_OWNED_SCOPE');
  check(typeof failBeforeCommit==='boolean','INVALID_HYBRID_FAULT_MODE');
  const known=['hydration.configure','npcSocial.configure','routine.set','routine.copyWorkdays','routine.restore',
   'mobility.configure','travel.redirect','food.enable','food.configure','fuel.configure','transit.configure',
   'neighborhood.enable','neighborhood.generate','neighborhood.expandDistrict','neighborhood.expandCity',
   'neighborhood.expandUrban','neighborhood.expandScale','studentEmployment.enable'];
  check(known.includes(command?.type),'HYBRID_FALLBACK_UNSUPPORTED_COMMAND');
  const before=loadMinuteGame(saveCanonical());
  const r=executeMinuteCommand(before,command);
  if(!r.ok)return clone(r);
  validateMinuteGame(r.state);
  const response=clone(r);
  check(!failBeforeCommit,'HYBRID_TEST_PRECOMMIT_FAILURE');
  retireOwner();return response;
 }

 function splitWorld(world){
  const {population,npcSocial,relationships,encounters,foodBank,...player}=world;
  const {actors:ignored,...metadata}=population;
  return {player,metadata,...(foodBank?{foodBank}:{})};
 }
 // Private canonical projection, never read actor records from the oracle.
 // Materialization is deliberately retained for this correctness-first cut.
 function newProjection(){
  return {records:reuseOwnedProjection?new Map():null,materialized:0,reused:0,skippedScans:0,localCandidates:0,consolidatedChecks:0};
 }
 function projectWorld(...args){return timed('projection',()=>projectWorldRaw(...args));}
 function projectWorldRaw(player,metadata,source,policy,relationships,encounters,projection=null,ids=null,finalWorld=false){
  const actors={},minute=player.timeline.minute,hydration=player.automaticHydration===true;
  for(const id of ids??indexed.order.keys()){
   const entry=source.get(id),previous=projection?.records?.get(id);
   // One private prefix only: a match replaces its participants' entry
   // objects, so their final records MUST be reprojected. Invitation
   // evaluation is read-only. No cache escapes to the next boundary.
   if(previous?.entry===entry&&previous.minute===minute&&previous.hydration===hydration){
    actors[id]=previous.actor;projection.reused++;continue;
   }
   const consolidate=finalWorld&&owned!==null&&leanOwnedProjection&&entry.kind==='compact';
   const {timeline,automaticHydration,...state}=promoteEntry(entry,pool,owned!==null&&batchOwnedProjection,consolidate);
   check(timeline.minute===minute&&automaticHydration===hydration,'INVALID_HYBRID_PLAYER_SNAPSHOT');
   actors[id]={...state,activity:timeline.activity};
   if(projection){
    projection.materialized++;
    if(consolidate)projection.consolidatedChecks++;
    projection.records?.set(id,{entry,minute,hydration,actor:actors[id]});
   }
  }
  return {...clone(player),population:{...clone(metadata),actors},npcSocial:clone(policy),
   relationships:clone(relationships),...(encounters===undefined?{}:{encounters:clone(encounters)})};
 }
 // The ONLY caller of the final-world materializer. Always construct
 // every actor and run the complete ordinary validator, including roster,
 // mobility, capacity, learning, money, and all shared reservations.
 function projectValidatedWorld(player,metadata,source,policy,relationships,encounters,projection=null){
  const s=projectWorld(player,metadata,source,policy,relationships,encounters,projection,null,true);
  timed('worldValidation',()=>validateMinuteGame(s));return s;
 }
 function ownedSnapshot(){
  if(owned.foodBank){
   const state={...projectWorld(owned.player,owned.metadata,entries,indexed.policy,indexed.relationships,indexed.encounters),
    foodBank:clone(owned.foodBank)};
   validateMinuteGame(state);return state;
  }
  return projectValidatedWorld(owned.player,owned.metadata,entries,indexed.policy,indexed.relationships,indexed.encounters);
 }
 // No detached whole-world response is needed by a player observation.
 // Still build a complete canonical-shaped READ-ONLY validation view at
 // this minute, including deferred physiology and learning. Every record,
 // roster, capacity and reservation check is the ordinary world check.
 // Borrowed fields are used ONLY by validators in this synchronous scope.
 function validatePrivateWorld(player,metadata,source,policy,relationships,encounters,projection){
  const s=timed('projection',()=>{
   const actors={},minute=player.timeline.minute,hydration=player.automaticHydration===true;
   for(const id of indexed.order.keys()){
    const entry=source.get(id),previous=projection.records?.get(id);
    if(previous?.entry===entry&&previous.minute===minute&&previous.hydration===hydration){
     actors[id]=previous.actor;projection.reused++;continue;
    }
    const {timeline,automaticHydration,...state}=privateValidationActor(entry,pool);
    check(timeline.minute===minute&&automaticHydration===hydration,'INVALID_HYBRID_PLAYER_SNAPSHOT');
    actors[id]={...state,activity:timeline.activity};
   }
   return {...player,population:{...metadata,actors},npcSocial:policy,relationships,
    ...(encounters===undefined?{}:{encounters})};
  });
  timed('worldValidation',()=>validateObservedWorld(s));
 }
 function observationFrom(player,encounters,spatial){
  // The committed index supplies only perceived positions. Naming uses
  // precisely the existing discovery rule and membership of local ids.
  const contacts=spatial.query(player,npcIdentity('p').home,{track:false});
  const knowledge={population:{actors:Object.fromEntries(contacts.map(c=>[c.id,true]))},encounters};
  return {kind:'hybrid-observation-v1',minute:player.timeline.minute,player:clone(player),
   encounters:clone(encounters??{active:null,history:{}}),
   contacts:contacts.map(({id,position,context})=>({id,name:perceivedNpcName(knowledge,id),position:clone(position),context}))};
 }
 // A browser pilot may reconcile detail at a committed command boundary
 // without requesting or exposing the private canonical actor store.
 // Membership placeholders suffice for the existing policy: actual local
 // contacts come from the reconciled spatial index, not invented readings.
 // Stateless policy in this cut; the dynamic grace policy is future QA.
 function reconcilePlayerDetail(){
  const local=indexed.spatial.query(owned.player,npcIdentity('p').home,{track:false});
  const actors=Object.fromEntries([...indexed.order.keys()].map(id=>[id,true]));
  const plan=hybridDetailPlan({...owned.player,population:{...owned.metadata,actors},
   relationships:indexed.relationships,npcSocial:indexed.policy,encounters:indexed.encounters},{localContacts:local});
  const actual=api.applyDetailPlan(plan);
  return {minute:actual.minute,detailed:actual.lod1.length,compact:actual.lod2.length+actual.lod3.length,blocked:actual.blocked.length};
 }
 function ownedObservation(){
  return observationFrom(owned.player,indexed.encounters,indexed.spatial);
 }
 function attachObservation(result,player,encounters,spatial){
  const {state:ignored,...rest}=result;
  return {...rest,observation:timed('observation',()=>observationFrom(player,encounters,spatial))};
 }
 function publicObservedResult(result){
  // No NPC reports, invisible meetings, relationship store, roster or
  // canonical-shaped state in the player-facing response. The aggregate
  // reports remain available internally for conservation and rollback.
  const {state,populationAdvance,npcReports,npcEncountersCompleted,promotions,...visible}=result;
  return visible;
 }
 // Common zero-minute authorization for both shadow and owned modes.
 // Stage the changes, including every validation and detached response,
 // before either caller publishes its part of the world.
 function stagePlayerCommand(candidate,command){
  const from=indexed.spatial.minute,active=indexed.encounters?.active,actors=candidate.population.actors;
  const result=executeMinuteCommand(candidate,command);
  if(!result.ok)return {response:{...clone(result),promotions:[]}};
  const {metadata}=splitWorld(candidate);
  check(result.elapsed===0&&result.state.timeline.minute===from&&sameFact(result.state.npcSocial,indexed.policy)&&
   sameFact(splitWorld(result.state).metadata,metadata),'INVALID_HYBRID_PLAYER_COMMAND_RESULT');
  // Conversations are world-owned; standalone actor validation would
  // reject a legitimate participant without its corresponding reservation.
  validateMinuteGame(result.state);
  const target=active?.npcId??result.state.encounters?.active?.npcId,staged=new Map(),promotions=[];
  for(const id of indexed.order.keys()){
   if(sameFact(result.state.population.actors[id],actors[id]))continue;
   check(id===target,'INVALID_HYBRID_PLAYER_COMMAND_RESULT');
   const old=get(id),actor={...clone(npcActor(result.state,id)),automaticHydration:candidate.automaticHydration===true};
   check(detailedAllowed(actor)&&sameGeometry(geometry(old),actor),'INVALID_HYBRID_PLAYER_GEOMETRY');
   if(old.kind==='compact')promotions.push(id);
   staged.set(id,{kind:'detailed',actor});
  }
  const encounters=clone(result.state.encounters),relationships=clone(result.state.relationships),reserved=reservedIds(indexed.policy,encounters);
  for(const id of reserved)check((staged.get(id)??get(id)).kind==='detailed','HYBRID_SOCIAL_DETAIL_REQUIRED');
  return {staged,nextIndexed:{...indexed,encounters,relationships,reserved},response:{...clone(result),promotions}};
 }
 function rejectOwned(code,unsupported=false,observed=false){
  const r={ok:false,code,elapsed:0,...(unsupported?{unsupported:true}:{})};
  return observed?attachObservation(r,owned.player,indexed.encounters,indexed.spatial):{...r,state:ownedSnapshot()};
 }
 function assertOwnedPopulation(staged,reports,elapsed){
  const money=e=>e.kind==='detailed'?e.actor.moneyCents:e.record.moneyCents;
  for(const [id,entry] of staged){
   const initial=get(id),p=reports[id];
   check(p.elapsed===elapsed&&Object.values(p.activityMinutes).reduce((a,b)=>a+b,0)===elapsed,'HYBRID_POPULATION_CONSERVATION');
   check(Object.values(p.ledger).reduce((n,x)=>n+BigInt(x),0n)===BigInt(money(entry))-BigInt(money(initial)),
    'HYBRID_POPULATION_MONEY_CONSERVATION');
   assertPayrollConservation(initial,entry,p);
  }
 }
 function advanceOwnedAid(command,failBeforeCommit,observed){
  if(!['advance','routine.advance'].includes(command.type)||!Number.isSafeInteger(command.minutes)||command.minutes<=0)
   return rejectOwned('HYBRID_AID_OWNED_SCOPE',true,observed);
  const from=owned.player.timeline.minute,to=from+command.minutes,dateBoundary=nextInitiativeBoundary(from);
  const travelToBank=a=>a?.id==='travel'&&a.destination===owned.foodBank.place;
  const current=[...entries.values()];
  const ownVisit=owned.player.timeline.activity?.id===aidActivityId;
  const npcInFlight=current.some(e=>e.kind==='detailed'&&
   (e.actor.timeline.activity?.id===aidActivityId||travelToBank(e.actor.timeline.activity)));
  if(!validMinute(to)||dateBoundary===null||to>dateBoundary||(!ownVisit&&!npcInFlight)||
    current.some(e=>e.kind!=='detailed')||(!ownVisit&&command.type!=='routine.advance'))
   return rejectOwned('HYBRID_AID_OWNED_SCOPE',true,observed);
  const before=ownedSnapshot();
  if(nextFoodBankBoundary(before,to)!==to)return rejectOwned('HYBRID_AID_OWNED_SCOPE',true,observed);
  const visitors=new Map();
  for(const [id,e] of entries)if(e.actor.timeline.activity?.id===aidActivityId)
   visitors.set(id,advanceDetailedHybridAidVisitor(before,{id,kind:'detailed'},to));
  const self=advanceHybridPlayerPrefix(owned.player,command);
  if(!self.ok)return rejectOwned(self.code,false,observed);
  check(self.elapsed===to-from,'HYBRID_AID_OWNED_CLOCK');
  const {staged,result}=stageHybrid(to,visitors);
  const checkClock=(report)=>check(report.elapsed===self.elapsed&&
   Object.values(report.activityMinutes).reduce((a,b)=>a+b,0)===self.elapsed,'HYBRID_AID_OWNED_CLOCK');
  checkClock(self);
  check(self.receipts.reduce((n,r)=>n+BigInt(r.deltaCents),0n)===
   BigInt(self.state.moneyCents)-BigInt(owned.player.moneyCents),'HYBRID_PLAYER_MONEY_CONSERVATION');
  assertOwnedPopulation(staged,result.reports,self.elapsed);
  // Visitor dispatch returns detached NPC records with the world flag
  // stripped. Restore the private lane's usual policy view, not its save.
  for(const [id] of visitors)staged.get(id).actor.automaticHydration=owned.player.automaticHydration===true;
  const prefix=projectWorld(self.state,owned.metadata,staged,indexed.policy,indexed.relationships,indexed.encounters);
  const settlement=stageHybridFoodBankBoundary(before,{...self,state:prefix,npcReports:result.detailedReports});
  const arrived=foodBankArrivals(before,settlement.state);
  if(to===dateBoundary){
   const b=settlement.state.foodBank;
   const pending=[...staged.values()].filter(e=>e.actor.timeline.activity?.id===aidActivityId).length;
   const arrivals=settlement.state.timeline.activity?.id===aidActivityId?1:0;
   const slots=Math.min(b.rules.maxDailyVisits-b.dayVisits,
    Math.floor(Math.min(bankStock(b,'rice'),bankStock(b,'vegetables'))/b.rules.packagePortions));
   // Until scheduling is integrated, only allow a boundary where it is
   // structurally impossible to launch a visit or match a pair.
   if(arrived.length||staged.size-pending>=2||slots>pending+arrivals)
    return rejectOwned('HYBRID_AID_OWNED_SCOPE',true,observed);
  }
  const state=arrived.length?stageHybridNpcAidArrivals(before,settlement.state,result.reports):settlement.state;
  for(const [id,e] of staged)e.actor={...npcActor(state,id),automaticHydration:owned.player.automaticHydration===true};
  const next=splitWorld(state);
  const changes=[...staged].filter(([id,e])=>!sameGeometry(geometry(get(id)),geometry(e)))
   .map(([id,e])=>npcSpatialAnchor(id,geometry(e),indexed.order.get(id)));
  const response=indexed.spatial.reconcile(to,changes,()=>{
   const r={...self,state:observed?undefined:clone(state),aidReceipts:clone(settlement.playerAidReceipts),
    populationAdvance:{...result,started:[],completed:[],promotions:[]}};
   const ready=observed?attachObservation(r,next.player,indexed.encounters,indexed.spatial):r;
   check(!failBeforeCommit,'HYBRID_TEST_PRECOMMIT_FAILURE');return ready;
  });
  publish(staged);owned=next;return response;
 }
 function executeOwned(command,{failBeforeCommit=false}={},observed=false){
  check(typeof failBeforeCommit==='boolean','INVALID_HYBRID_FAULT_MODE');
  if(owned.foodBank)return advanceOwnedAid(command??{},failBeforeCommit,observed);
  const type=command?.type,advancing=['advance','routine.advance'].includes(type);
  const zeroTime=['encounter.start','encounter.cancel','activity.start','activity.cancel','secondary.start','secondary.cancel','event.resolve','initiative.configure','initiative.respond'];
  // Unsupported scope is explicit and rejected before any staging. Never
  // turn a failed invariant or a rejected command into a fallback attempt.
  if(!advancing&&!zeroTime.includes(type))return rejectOwned('HYBRID_OWNED_UNSUPPORTED',true,observed);
  if(!advancing){
   const candidate=ownedSnapshot();
   const tx=timed('zeroTimeAuthorization',()=>stagePlayerCommand(candidate,command));
   if(!tx.response.ok)return observed?attachObservation(tx.response,owned.player,indexed.encounters,indexed.spatial):tx.response;
   const nextOwned=clone(splitWorld(tx.response.state));
   const response=observed?attachObservation(tx.response,nextOwned.player,tx.nextIndexed.encounters,tx.nextIndexed.spatial):tx.response;
   check(!failBeforeCommit,'HYBRID_TEST_PRECOMMIT_FAILURE');
   publish(tx.staged);indexed=tx.nextIndexed;owned=nextOwned;
   return response;
  }
  const from=owned.player.timeline.minute;
  check(from===indexed.spatial.minute,'HYBRID_PLAYER_TIME_CONSERVATION');
  if(!Number.isSafeInteger(command.minutes)||command.minutes<=0||command.minutes>MINUTES_PER_WEEK)return rejectOwned('INVALID_DURATION',false,observed);
  if(owned.player.initiative?.pending){
   const response={...emptyHybridAdvanceReport(observed?owned.player:ownedSnapshot()),code:'INVITATION_PENDING',
    populationAdvance:{minute:from,reports:{},detailedReports:{},started:[],completed:[],promotions:[]}};
   const ready=observed?attachObservation(response,owned.player,indexed.encounters,indexed.spatial):response;
   check(!failBeforeCommit,'HYBRID_TEST_PRECOMMIT_FAILURE');return ready;
  }
  const end=from+command.minutes;
  if(!validMinute(end))return rejectOwned('CLOCK_OVERFLOW',false,observed);
  const deadline=nextInitiativeBoundary(from);
  check(deadline!==null,'INVALID_HYBRID_SOCIAL_WINDOW');
  if(end<=deadline)return advanceOwnedSlice(command,failBeforeCommit,observed);
  return advanceOwnedWindow(command,end,failBeforeCommit,observed);
 }
 // Retain only aggregate reports and the last detached world, not a
 // full population snapshot for each boundary in a long command.
 function mergePopulationReport(total,part){
  const out=total??{minute:part.minute,reports:{},detailedReports:{},started:[],completed:[],promotions:[],
   socialMetrics:{},metrics:{boundaryCount:0,ownedProjection:{materialized:0,reused:0,skippedScans:0,localCandidates:0,consolidatedChecks:0}}};
  const firstPositive=Object.keys(out.reports).length===0;
  if(Object.keys(part.reports).length){
   if(firstPositive){
    out.detailedReports=clone(part.detailedReports);
   }else for(const id of Object.keys(out.detailedReports)){
    if(part.detailedReports[id])out.detailedReports[id]=mergeHybridAdvanceReport(out.detailedReports[id],part.detailedReports[id]);
    else delete out.detailedReports[id];
   }
  }
  for(const [id,p] of Object.entries(part.reports)){
   const r=out.reports[id];
   if(!r){out.reports[id]=clone(p);continue;}
   for(const k of ['elapsed','paid','walkedMeters','automaticWaterMinutes','agendaDecisions'])r[k]+=p[k];
   for(const [k,n] of Object.entries(p.activityMinutes))r.activityMinutes[k]=(r.activityMinutes[k]??0)+n;
   for(const [k,n] of Object.entries(p.ledger))r.ledger[k]=(BigInt(r.ledger[k]??'0')+BigInt(n)).toString();
   if(p.payroll){
    const q=r.payroll??={accruedCents:'0',paidCents:'0'};
    for(const k of ['accruedCents','paidCents'])q[k]=(BigInt(q[k])+BigInt(p.payroll[k])).toString();
   }
  }
  for(const k of ['started','completed','promotions'])out[k].push(...part[k]);
  for(const [k,n] of Object.entries(part.socialMetrics??{}))out.socialMetrics[k]=(out.socialMetrics[k]??0)+n;
  if(part.encounterCompleted)out.encounterCompleted=part.encounterCompleted;
  for(const [k,n] of Object.entries(part.metrics?.ownedProjection??{}))out.metrics.ownedProjection[k]+=n;
  out.minute=part.minute;out.metrics.boundaryCount++;
  return out;
 }
 function advanceOwnedWindow(command,end,failBeforeCommit,observed){
  const from=owned.player.timeline.minute,before={entries,indexed,owned,detailedDraftScope};
  const boundaries=createWorldBoundaryPlan(from,end,nextInitiativeBoundary);
  let committed=false,failure=null,total=null,population=null;
  try{
   // Every intermediate publication belongs to a private synchronous
   // branch. No external callback can see it. The agenda pool is read-only
   // on these advance paths; all records are staged by the existing kernels.
   entries=new Map(entries);
   indexed={...indexed,spatial:indexed.spatial.fork()};
   detailedDraftScope=reuseDetailedDrafts?createNpcDraftScope({freezeOwnedWeeks:true}):null;
   while(owned.player.timeline.minute<end){
    const minute=owned.player.timeline.minute,stop=boundaries.nextMinute;
    const r=advanceOwnedSlice({...command,minutes:stop-minute},false,observed);
    if(!r.ok){failure=r.code;break;}
    total=mergeHybridAdvanceReport(total,r);
    if(observed)total.observation=r.observation;
    population=mergePopulationReport(population,r.populationAdvance);
    if(['EVENT_PENDING','INVITATION_PENDING','CLOCK_HORIZON'].includes(r.code)||isFoodBlock(r.code))break;
    boundaries.reconcile(owned.player.timeline.minute);
    if(!r.elapsed||command.type==='advance'&&!owned.player.timeline.activity)break;
   }
   if(failure===null){
    check(total&&population&&owned.player.timeline.minute-from===total.elapsed&&population.minute===owned.player.timeline.minute&&
     Object.values(total.activityMinutes).reduce((a,b)=>a+b,0)===total.elapsed,'HYBRID_PLAYER_TIME_CONSERVATION');
    check(total.receipts.reduce((n,r)=>n+BigInt(r.deltaCents),0n)===BigInt(owned.player.moneyCents)-BigInt(before.owned.player.moneyCents),'HYBRID_PLAYER_MONEY_CONSERVATION');
    const money=e=>e.kind==='detailed'?e.actor.moneyCents:e.record.moneyCents;
    if(total.elapsed)for(const [id,entry] of entries){
     const p=population.reports[id];
     check(p.elapsed===total.elapsed&&Object.values(p.activityMinutes).reduce((a,b)=>a+b,0)===total.elapsed,'HYBRID_POPULATION_CONSERVATION');
     check(Object.values(p.ledger).reduce((n,x)=>n+BigInt(x),0n)===BigInt(money(entry))-BigInt(money(before.entries.get(id))),'HYBRID_POPULATION_MONEY_CONSERVATION');
     assertPayrollConservation(before.entries.get(id),entry,p);
    }
    total.populationAdvance=population;
    // Fault injected only AFTER all effective prefixes, including the
    // last reservation/arrival. A failure discards the entire fork.
    check(!failBeforeCommit,'HYBRID_TEST_PRECOMMIT_FAILURE');
    committed=true;return total;
   }
  }finally{
   if(!committed){entries=before.entries;indexed=before.indexed;owned=before.owned;detailedDraftScope=before.detailedDraftScope;}
  }
  return rejectOwned(failure,false,observed);
 }
 function advanceOwnedSlice(command,failBeforeCommit,observed){
  const from=owned.player.timeline.minute,deadline=nextInitiativeBoundary(from);
  check(deadline!==null&&command.minutes<=deadline-from,'INVALID_HYBRID_SOCIAL_WINDOW');
  // Initiative is world policy, not an actor-local command or clock.
  const {initiative,...actor}=owned.player;
  const r=timed('playerKernel',()=>advanceHybridPlayerPrefix(actor,command,indexed.encounters?.active??null));
  if(!r.ok)return rejectOwned(r.code,false,observed);
  if(initiative!==undefined)r.state={...r.state,initiative:clone(initiative)};
  const until=r.state.timeline.minute;
  check(until-from===r.elapsed&&r.elapsed>=0&&until<=deadline,'HYBRID_PLAYER_TIME_CONSERVATION');
  const finish=({staged,policy,relationships,encounters,report,projection=newProjection()})=>{
   let s;
   if(observed)validatePrivateWorld(r.state,owned.metadata,staged,policy,relationships,encounters,projection);
   else s=projectValidatedWorld(r.state,owned.metadata,staged,policy,relationships,encounters,projection);
   // Full world validation remains mandatory even when a detached actor
   // record was reused. Counters describe work, never persistent facts.
   const {materialized,reused,skippedScans,localCandidates,consolidatedChecks}=projection;
   report.metrics={...report.metrics,ownedProjection:{materialized,reused,skippedScans,localCandidates,consolidatedChecks}};
   // Exact ledger conservation, including compact receipts aggregated by
   // reason. Learning approximation does not waive time or money.
   if(r.elapsed)assertOwnedPopulation(staged,report.reports,r.elapsed);
   const nextOwned={player:clone(r.state),metadata:owned.metadata};
   const response=timed('detachedResponse',()=>({...clone(r),state:s,populationAdvance:observed?report:clone(report),
    ...(report.encounterCompleted?{encounterCompleted:clone(report.encounterCompleted)}:{}),
    ...(report.completed.length?{npcEncountersCompleted:clone(report.completed)}:{})}));
   const ready=observed?attachObservation(response,r.state,encounters,indexed.spatial):response;
   // On a positive prefix this runs INSIDE spatial.reconcile: a late
   // failure restores anchors, expiry queue, clock and metrics as well.
   check(!failBeforeCommit,'HYBRID_TEST_PRECOMMIT_FAILURE');
   return {nextOwned,response:ready};
  };
  if(r.elapsed===0){
   const tx=finish({staged:entries,policy:indexed.policy,relationships:indexed.relationships,encounters:indexed.encounters,
    report:{minute:from,reports:{},detailedReports:{},started:[],completed:[],promotions:[]}});
   owned=tx.nextOwned;return tx.response;
  }
  const allowMatching=!r.state.event&&!['EVENT_PENDING','CLOCK_HORIZON'].includes(r.code)&&!isFoodBlock(r.code);
  return advanceIndexed(until,allowMatching,r,finish);
 }
 // Complete existing reservations at their actual end, even on a partial
 // prefix. New consent is evaluated only at the absolute social boundary
 // and only if the player transaction did not stop for a higher priority.
 function advanceIndexed(until,allowMatching,playerResult=null,finishOwned=null){
   check(indexed,'HYBRID_INDEXED_SOCIAL_REQUIRED');
   const {spatial,order}=indexed,from=spatial.minute;
   const deadline=nextBoundary(from,npcSocialRules.interval);
   check(validMinute(until)&&until>from&&deadline!==null&&until<=deadline,'INVALID_HYBRID_SOCIAL_WINDOW');
   let policy=indexed.policy,relationships=indexed.relationships,encounters=indexed.encounters;
   const reservedResults=new Map(),completed=[];
   const playerActive=encounters?.active;
   let encounterCompleted=null;
   if(playerActive){
    const e=get(playerActive.npcId);check(e.kind==='detailed'&&playerResult,'HYBRID_SOCIAL_DETAIL_REQUIRED');
    const shared=playerActive.mode==='secondary'?playerResult.secondaryMinutes:playerResult.activityMinutes;
    check(shared?.conversation===Math.min(until,playerActive.end)-from,'HYBRID_PLAYER_TIME_CONSERVATION');
    reservedResults.set(playerActive.npcId,advanceHybridPlayerPartner(playerActive,e.actor,until));
    // Canonical order: settle Alex's contact before any NPC pair history.
    if(until>=playerActive.end){
     encounters=closeEncounter(encounters,playerActive.end);
     relationships=applyWorldContact(relationships,playerActive,playerActive.end);
     encounterCompleted={npcId:playerActive.npcId,minutes:playerActive.end-playerActive.start,minute:playerActive.end,cancelled:false};
     if(!finishOwned)check(sameFact(playerResult.encounterCompleted,encounterCompleted),'HYBRID_PLAYER_ENCOUNTER_FACT_MISMATCH');
    }
   }
   for(const session of npcSocialSessions(policy).sort((a,b)=>a.end-b.end)){
    const pair=session.participants.map(id=>{
     const e=get(id);check(e.kind==='detailed','HYBRID_SOCIAL_DETAIL_REQUIRED');return e.actor;
    });
    const results=advanceHybridNpcPair(session,pair,until);
    session.participants.forEach((id,i)=>{
     check(!reservedResults.has(id),'DUPLICATE_HYBRID_RESERVATION');reservedResults.set(id,results[i]);
    });
    if(until>=session.end){
     policy=completeNpcEncounter(policy,session);relationships=applyNpcContact(relationships,session);
     completed.push({...session,minutes:session.end-session.start});
    }
   }
   const {all,staged,result}=timed('npcDispatch',()=>stageHybrid(until,reservedResults)),changed=[];
   // Derive geometry changes from the already staged dispatch results,
   // not an additional population materialization or oracle-world feed.
   for(const [id,old] of all){
    const a=geometry(old),b=geometry(staged.get(id));
    if(!sameGeometry(a,b))changed.push(npcSpatialAnchor(id,b,order.get(id)));
   }
   const next=spatial.reconcile(until,changed,()=>{
    // Same priority as the canonical world: settle existing contact,
    // offer the player a choice, then (only without an offer) match NPCs.
    let invitation=null;
    const projection=finishOwned?newProjection():null;
    if(finishOwned&&allowMatching&&until===deadline&&playerResult.state.initiative?.enabled){
     if(reuseOwnedProjection&&!invitationScanDue(playerResult.state))projection.skippedScans++;
     else{
      // Invitation is a read of stationary local candidates only. The
      // private subset is NOT a valid world/save and never reaches the
      // command executor or world validator. The ordinary proposal still
      // checks perception, knowledge, needs, consent and schedules on
      // each included actor, not just its spatial anchor.
      const ids=leanOwnedProjection?spatial.stationaryIds(playerResult.state,npcIdentity('p').home):null;
      if(ids!==null)projection.localCandidates+=ids.length;
      const invitationView=projectWorld(playerResult.state,owned.metadata,staged,policy,relationships,encounters,projection,ids);
      invitation=timed('initiativeDecision',()=>proposeInvitation(invitationView,minuteActivities,minuteDurations));
      if(invitation){
       playerResult.state={...playerResult.state,initiative:recordInvitation(playerResult.state.initiative,invitation)};
       playerResult.code='INVITATION_PENDING';
      }
     }
    }
    const match=allowMatching&&!invitation&&until===deadline?timed('npcMatching',()=>proposeIndexedNpcEncounters(spatial,policy,id=>{
     const e=staged.get(id);
     // A leased sleeper is provably unavailable for leisure conversation.
     // Do not hand a consumer a stale needs vector at a newer minute.
     return e.kind==='detailed'?e.actor:e.sleepLease?null:actorView(e.record,pool);
    },order,minuteDurations,encounters?.active?.npcId??null)):{sessions:[],consentChecks:0,candidateChecks:0,eligible:0,groups:0};
    const reserved=reservedIds(policy,encounters),promotions=[];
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
    const output={...result,...(encounterCompleted?{encounterCompleted}:{}),started:clone(match.sessions),completed:clone(completed),promotions:[...promotions],
     socialMetrics:{geometryChanges:changed.length,consentChecks:match.consentChecks,candidateChecks:match.candidateChecks,
      eligible:match.eligible,groups:match.groups}};
    const prepared=finishOwned?finishOwned({staged,policy,relationships,encounters,report:output,projection}):null;
    return {reserved,output,prepared};
   });
   // All potentially rejecting work has completed. No callbacks or
   // materialization between publication of the registry and the player.
   publish(staged);indexed={...indexed,policy,relationships,encounters,reserved:next.reserved};
   if(next.prepared){owned=next.prepared.nextOwned;return next.prepared.response;}
   return next.output;
 }
}

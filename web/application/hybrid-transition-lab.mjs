// #38 H3a: transaction-local representation transition laboratory.
// Exactly one authoritative representation per registered individual.
// No integrated world, social reservations or persistent registry.
// Default exact-continuity mode rejects skill practice. Opt-in reduced
// mode models actual exposure with a calibrated approximation.
import {validMinute,MINUTES_PER_WEEK} from '../domain/clock.mjs';
import {advanceIdleLearningMinutes} from '../domain/learning.mjs';
import {validateMinuteGame,minuteActivities,minuteDurations} from './minute-engine.mjs';
import {compactRoutineResident,advanceCompactRoutines} from './compact-routine.mjs';
import {createCompactAgendaPool} from './compact-agenda.mjs';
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
 const {record,continuity,idleElapsed}=entry;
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
export function createHybridTransitionLab({learningMode='exact'}={}){
 check(['exact','reduced'].includes(learningMode),'INVALID_HYBRID_LEARNING_MODE');
 const entries=new Map(),pins=new Set(),pool=createCompactAgendaPool(minuteDurations);
 function get(id){const e=entries.get(id);check(e,'UNKNOWN_HYBRID_RESIDENT');return e;}
 function promote(id){
  const e=get(id),actor=promoteEntry(e,pool);
  entries.set(id,{kind:'detailed',actor});return clone(actor);
 }
 return Object.freeze({
  get size(){return entries.size;},
  get templateCount(){return pool.size;},
  register(id,actor){
   check(typeof id==='string'&&id.length>0&&id.length<=128&&id!=='p'&&!entries.has(id),'INVALID_HYBRID_RESIDENT');
   const a=clone(actor);validateMinuteGame(a);
   check(detailedAllowed(a),'HYBRID_UNSUPPORTED_DETAIL');
   entries.set(id,{kind:'detailed',actor:a});
  },
  view(id){
   const e=get(id);
   return e.kind==='detailed'?{id,lod:1,pinned:pins.has(id),actor:clone(e.actor)}:
    {id,lod:e.lod,pinned:false,record:clone(e.record),idleElapsed:e.idleElapsed};
  },
  demote(id,lod=3){
   const e=get(id);
   check(e.kind==='detailed'&&[2,3].includes(lod)&&!pins.has(id),'HYBRID_DEMOTION_BLOCKED');
   check(detailedAllowed(e.actor),'HYBRID_UNSUPPORTED_DETAIL');
   const record=compactRoutineResident(id,e.actor,pool,minuteActivities);
   check(record,'HYBRID_DETAILED_REQUIRED');
   const continuity=clone(Object.fromEntries(Object.entries(e.actor).filter(([k])=>continuityKeys.has(k))));
   entries.set(id,{kind:'compact',lod,record,continuity,idleElapsed:0});
   return this.view(id);
  },
  promote,
  pin(id){
   // An external observer/dependency must see an exact detailed state
   // first. The pin is applied only after successful materialization.
   const actor=promote(id);pins.add(id);return actor;
  },
  unpin(id){get(id);return pins.delete(id);},
  advanceCompact(until){
   check(validMinute(until),'INVALID_HYBRID_WINDOW');
   const compact=[...entries.entries()].filter(([,e])=>e.kind==='compact');
   check(compact.length>0,'EMPTY_HYBRID_COHORT');
   const from=compact[0][1].record.minute;
   check(compact.every(([,e])=>e.record.minute===from)&&until>=from&&until-from<=MINUTES_PER_WEEK,'INVALID_HYBRID_WINDOW');
   const staged=new Map(),reports=new Map(),metrics={residentCount:compact.length,frontierDispatches:0};
   if(learningMode==='reduced')metrics.learning={spans:0,blocks:0,exactPracticeMinutes:0,practicedMinutes:0};
   // The existing hydration policy belongs to each individual. Two
   // independent queues if policies differ; no simulated shared effects.
   for(const hydration of [false,true]){
    const group=compact.filter(([,e])=>(e.continuity.automaticHydration===true)===hydration);
    if(!group.length)continue;
    const learningById=learningMode==='reduced'?new Map(group.filter(([,e])=>e.continuity.modules.learning)
     .map(([id,e])=>[id,e.continuity])):null;
    const out=advanceCompactRoutines(group.map(([,e])=>e.record),pool,minuteActivities,minuteDurations,until,
     {automaticHydration:hydration,learningById});
    metrics.frontierDispatches+=out.metrics.frontierDispatches;
    if(out.metrics.learning)for(const k of Object.keys(metrics.learning))metrics.learning[k]+=out.metrics.learning[k];
    for(const record of out.residents){
     const old=get(record.id),report=out.reports[record.id];
     if(learningMode==='exact'&&old.continuity.modules.learning){
      check(!Object.entries(report.activityMinutes).some(([id,n])=>n>0&&minuteActivities[id]?.skill),'HYBRID_LEARNING_DETAIL_REQUIRED');
     }
     const idleElapsed=old.idleElapsed+(learningMode==='exact'&&old.continuity.modules.learning?report.elapsed:0);
     check(Number.isSafeInteger(idleElapsed)&&idleElapsed<=record.minute,'INVALID_HYBRID_LEARNING_ANCHOR');
     const continuity=out.learning?.[record.id]?{...old.continuity,...out.learning[record.id]}:old.continuity;
     staged.set(record.id,{...old,record,continuity,idleElapsed});reports.set(record.id,report);
    }
   }
   check(staged.size===compact.length,'HYBRID_POPULATION_CONSERVATION');
   // No update has been published if any individual failed or requires
   // detailed learning. The caller must promote/retry, not drop time.
   for(const [id,e] of staged)entries.set(id,e);
   return {minute:until,reports:Object.fromEntries(reports),metrics};
  }
 });
}

// #38 H2 laboratory: compact individual interval and actual heap dispatch.
// Not a canonical save or a replacement for the detailed actor engine.
// Only bounded stationary sleep/rest/paid work with an existing exact
// horizon. Preserve physiology, place and money exactly within that
// horizon; skill practice, history and next agenda decisions are excluded.
import {validMinute,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {advanceMinuteNeeds,validateMinuteNeeds} from '../domain/minute-needs.mjs';
import {settlePaidMinutes,settleMinuteEnd,validMoney} from '../domain/economy.mjs';
import {projectNpcFrontier} from './actor-frontier-index.mjs';
import {createHybridEventCalendar,hybridPhase,hybridUrgency} from './hybrid-event-calendar.mjs';

const stationary=new Set(['sleep','rest','work']);
const check=(ok,code)=>{if(!ok)throw new RangeError(code);};
function moneyAt(anchor,to,descriptor){
 const elapsed=to-anchor.minute,activity=anchor.activity;
 if(elapsed===0)return {moneyCents:anchor.moneyCents,payrollRemainder:anchor.payrollRemainder,paidMinutes:0};
 const paidMinutes=activity.id==='work'?elapsed:0;
 const payroll=settlePaidMinutes(anchor.moneyCents,{elapsedMinutes:elapsed,paidMinutes,practiceMinutes:0,
  hourlyRateCents:descriptor.incomeCents??'0',remainder:anchor.payrollRemainder});
 const settled=settleMinuteEnd(payroll.balance,activity.id,descriptor,to,to===activity.end);
 return {moneyCents:settled.balance,payrollRemainder:payroll.remainder,paidMinutes};
}
// Input is a canonical committed actor and the same catalogue used by the
// detailed engine. No retroactive history and no unsupported activity.
export function createCompactNpcInterval(id,actor,until,catalog,{automaticHydration=false}={}){
 const from=actor.timeline.minute,a=actor.timeline.activity;
 check(typeof id==='string'&&id.length>0&&id.length<=128&&validMinute(from)&&validMinute(until)&&until>=from,
  'INVALID_COMPACT_INTERVAL');
 if(!a||!stationary.has(a.id)||a.secondary||actor.place===null||actor.food!==null||actor.event!==null||
  actor.modules?.events!==false||actor.mobility?.position?.node!==actor.place||
  !['id','start','end','practicePercent'].every(k=>Object.hasOwn(a,k))||Object.keys(a).length!==4)return null;
 const descriptor=catalog[a.id];
 if(!descriptor||descriptor.skill||(descriptor.costCents??'0')!=='0'||
  (a.id!=='work'&&(descriptor.incomeCents??'0')!=='0'))return null;
 const frontier=projectNpcFrontier(actor,until,catalog,{remote:true,automaticHydration});
 if(frontier?.mode!=='exact'||!['idle','paid'].includes(frontier.kind))return null;
 validateMinuteNeeds(actor.needs);
 check(validMoney(actor.moneyCents)&&Number.isInteger(actor.payrollRemainder)&&actor.payrollRemainder>=0&&actor.payrollRemainder<60,
  'INVALID_COMPACT_MONEY');
 const anchor=Object.freeze({id,minute:from,place:actor.place,
  activity:Object.freeze({id:a.id,start:a.start,end:a.end,practicePercent:a.practicePercent}),
  needs:Object.freeze({...actor.needs}),moneyCents:actor.moneyCents,payrollRemainder:actor.payrollRemainder});
 const effects=Object.freeze({...descriptor});
 // Positive payroll accrual cannot overflow earlier if the end credit
 // before housing is safe. A possible economic failure stays detailed.
 try{moneyAt(anchor,frontier.minute,effects);}catch(error){
  if(error.code==='MONEY_OVERFLOW')return null;throw error;
 }
 return Object.freeze({anchor,deadline:frontier.minute,reasons:frontier.reasons,effects});
}
// Exact projection of the retained fields, not complete actor parity.
// No mutation, no repeated tick and no write-back to a detailed record.
export function projectCompactNpc(interval,to){
 const {anchor,deadline,effects}=interval,elapsed=to-anchor.minute;
 check(validMinute(to)&&to>=anchor.minute&&to<=deadline,'INVALID_COMPACT_PROJECTION');
 const completed=to===anchor.activity.end;
 const needs=elapsed?advanceMinuteNeeds(anchor.needs,{id:anchor.activity.id,from:anchor.minute,to,elapsed,completed},effects):{...anchor.needs};
 return {id:anchor.id,minute:to,place:anchor.place,activity:completed?null:{...anchor.activity},needs,...moneyAt(anchor,to,effects)};
}
// One queued frontier per compact individual. An earlier intervention
// replaces that frontier; the caller receives the exact retained fields
// at the intervention and decides whether to resume/replan/demote.
// No actor sweep or quarter-hour loop occurs when the calendar advances.
export function createCompactNpcCalendar(from){
 const calendar=createHybridEventCalendar(from),pending=new Map();
 const key=id=>'resident:'+id;
 return Object.freeze({
  get minute(){return calendar.minute;},
  get size(){return pending.size;},
  peek(){return calendar.peek();},
  register(interval){
   const {anchor,deadline}=interval;
   check(anchor.minute===calendar.minute&&deadline>anchor.minute&&!pending.has(anchor.id),'INVALID_COMPACT_REGISTRATION');
   const event=calendar.schedule({key:key(anchor.id),actorId:anchor.id,minute:deadline,phase:hybridPhase.settle,kind:'frontier'});
   pending.set(anchor.id,{interval,at:deadline});
   return event;
  },
  interrupt(id,at){
   const entry=pending.get(id);
   // Only an earlier intervention supersedes this intrinsic frontier.
   // Independent simultaneous/later incidents belong in the global
   // calendar, not silently discarded or fired before their timestamp.
   check(entry&&validMinute(at)&&at>=calendar.minute&&at<entry.at,'INVALID_COMPACT_INTERRUPTION');
   const event=calendar.schedule({key:key(id),actorId:id,minute:at,phase:hybridPhase.interrupt,urgency:hybridUrgency.high,kind:'interrupt'});
   entry.at=at;return event;
  },
  takeNext(until){
   const event=calendar.takeNext(until);
   if(!event)return null;
   const entry=pending.get(event.actorId);
   check(entry&&entry.at===event.minute,'INVALID_COMPACT_EVENT');
   const projection=projectCompactNpc(entry.interval,event.minute);
   pending.delete(event.actorId);
   const a=entry.interval.anchor.activity;
   return {event,projection,reasons:event.kind==='interrupt'?['external-interruption']:entry.interval.reasons,
    resumeCandidate:event.kind==='interrupt'&&event.minute<a.end?{activityId:a.id,originalEnd:a.end,remainingMinutes:a.end-event.minute}:null};
  }
 });
}

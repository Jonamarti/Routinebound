// #38 H4e: quiet paid work between indexed NPC-only social boundaries.
// Keep physiology and idle learning anchored, but settle actual pay and
// report each committed slice immediately. No future money is credited.
// Work can never authorize an autonomous exclusive leisure conversation;
// player/secondary interactions would require a materialization barrier.
import {validMinute,nextBoundary,MINUTES_PER_DAY,MINUTES_PER_WEEK} from '../domain/clock.mjs';
import {advanceMinuteNeeds,minuteNeedEffects} from '../domain/minute-needs.mjs';
import {automaticHydrationThreshold} from '../domain/secondary-actions.mjs';
import {validMoney,settlePaidMinutes} from '../domain/economy.mjs';
import {advanceReducedIdleLearning} from '../domain/compact-learning.mjs';
const check=(ok,code)=>{if(!ok)throw new RangeError(code);};
export function quietWorkDescriptor(descriptor){
 if(!descriptor||typeof descriptor!=='object'||
  ![Object.prototype,null].includes(Object.getPrototypeOf(descriptor)))return null;
 const effects={};
 for(const k of Reflect.ownKeys(descriptor)){
  const d=Object.getOwnPropertyDescriptor(descriptor,k),v=d.value;
  if(typeof k!=='string'||k==='__proto__'||!d.enumerable||!Object.hasOwn(d,'value')||
   !(v===null||['string','number','boolean','undefined'].includes(typeof v))||
   typeof v==='number'&&!Number.isFinite(v))return null;
  effects[k]=v;
 }
 if(effects.place!=='work'||effects.skill!=null||(effects.costCents??'0')!=='0'||
  !validMoney(effects.incomeCents)||BigInt(effects.incomeCents)<=0n)return null;
 let rate;
 try{rate=minuteNeedEffects('work',effects).continuous.hydration;}catch{return null;}
 return Object.freeze({effects:Object.freeze(effects),hydrationRate:rate,
  key:JSON.stringify(Object.entries(effects).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,typeof v,v]))});
}
export const quietWorkMinute=entry=>entry.workLease?.minute??entry.record.minute;
export function deferQuietWork(entry,until,descriptor,interval){
 if(!descriptor||entry.kind!=='compact'||entry.idleElapsed!==0||entry.sleepLease)return null;
 const {record,continuity,workLease}=entry,a=record.activity,from=quietWorkMinute(entry);
 check(validMinute(until)&&until===from+interval,'INVALID_QUIET_WORK_WINDOW');
 if(!a||a.id!=='work'||!Number.isSafeInteger(a.practicePercent)||a.practicePercent<0||a.practicePercent>100||
  Object.keys(a).length!==4||!['id','start','end','practicePercent'].every(k=>Object.hasOwn(a,k))||
  record.place===null||record.position.node!==record.place||
  record.place!==(record.sites.workplace??'work')||
  continuity.food!==null||continuity.event!==null||continuity.modules?.events!==false)return null;
 const hydration=continuity.automaticHydration===true;
 if(workLease&&(workLease.descriptor.key!==descriptor.key||workLease.automaticHydration!==hydration))return null;
 let deadline=workLease?.deadline??Math.min(a.end,nextBoundary(record.minute,MINUTES_PER_DAY)??a.end,
  record.minute+MINUTES_PER_WEEK);
 if(!workLease&&hydration){
  const value=record.needs.hydration,rate=descriptor.hydrationRate;
  if(value<automaticHydrationThreshold)return null;
  if(rate<0)deadline=Math.min(deadline,record.minute+Math.floor((value-automaticHydrationThreshold)/(-rate))+1);
 }
 // The ordinary kernel handles the whole boundary containing a first
 // strict hydration crossing, including a possible one-minute drink.
 // Never skip the completion minute or midnight housing.
 if(until>=deadline||!workLease&&until+interval>=deadline)return null;
 const elapsed=until-from;
 // The current balance/carry belong to the lease minute, NOT the older
 // physiological anchor. Positive wages cannot hide an earlier overflow.
 const pay=settlePaidMinutes(record.moneyCents,{elapsedMinutes:elapsed,paidMinutes:elapsed,practiceMinutes:0,
  hourlyRateCents:descriptor.effects.incomeCents,remainder:record.payrollRemainder});
 const ledger={};
 for(const e of pay.entries)ledger[e.reason]=(BigInt(ledger[e.reason]??'0')+BigInt(e.deltaCents)).toString();
 return {entry:{...entry,record:{...record,moneyCents:pay.balance,payrollRemainder:pay.remainder},
  workLease:{minute:until,deadline,automaticHydration:hydration,descriptor:workLease?.descriptor??descriptor}},
  report:{elapsed,paid:elapsed,walkedMeters:0,automaticWaterMinutes:0,agendaDecisions:0,activityMinutes:{work:elapsed},ledger}};
}
export function materializeQuietWork(entry){
 const lease=entry.workLease;if(!lease)return entry;
 const {record,continuity}=entry,{minute,deadline,descriptor}=lease,elapsed=minute-record.minute;
 check(entry.kind==='compact'&&record.activity?.id==='work'&&!entry.sleepLease&&elapsed>0&&elapsed<=MINUTES_PER_WEEK&&minute<deadline,
  'INVALID_QUIET_WORK_ANCHOR');
 const needs=advanceMinuteNeeds(record.needs,{id:'work',from:record.minute,to:minute,elapsed,completed:false},descriptor.effects);
 const nextContinuity=continuity.modules.learning?{...continuity,...advanceReducedIdleLearning(continuity,elapsed)}:continuity;
 const {workLease:ignored,...rest}=entry;
 // Wages and carry are ALREADY settled to minute. Never replay payroll.
 return {...rest,record:{...record,minute,needs},continuity:nextContinuity};
}

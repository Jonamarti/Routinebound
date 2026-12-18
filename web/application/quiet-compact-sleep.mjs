// #38 H4d: lazy quiet-sleep anchor for the experimental indexed cohort.
// An anchor owns exact physiology at its materialized minute. The lease
// minute is an observation of the same global clock, not a second clock.
// No income, cost, practice, secondary, completion or midnight may be
// skipped. Only compact entries in the opt-in reduced-learning lab.
import {validMinute,nextBoundary,MINUTES_PER_DAY,MINUTES_PER_WEEK} from '../domain/clock.mjs';
import {advanceMinuteNeeds,minuteNeedEffects} from '../domain/minute-needs.mjs';
import {advanceReducedIdleLearning} from '../domain/compact-learning.mjs';
import {advanceMonthlyPayroll} from '../domain/monthly-payroll.mjs';
const check=(ok,code)=>{if(!ok)throw new RangeError(code);};

// Snapshot one ordinary scalar descriptor per boundary. If the active
// catalogue changes, reconcile the elapsed part with the old descriptor
// before allowing the ordinary kernel to execute the new one.
export function quietSleepDescriptor(descriptor){
 if(!descriptor||typeof descriptor!=='object'||
  ![Object.prototype,null].includes(Object.getPrototypeOf(descriptor)))return null;
 const effects={};
 for(const k of Reflect.ownKeys(descriptor)){
  const d=Object.getOwnPropertyDescriptor(descriptor,k);
  if(typeof k!=='string'||k==='__proto__'||!d.enumerable||!Object.hasOwn(d,'value')||
   !['string','number','boolean','undefined'].includes(typeof d.value)&&d.value!==null)return null;
  effects[k]=d.value;
 }
 // Even a truthy "0" income descriptor changes the compact paid-minute
 // report; leave it on the ordinary path.
 if(effects.incomeCents||effects.skill||(effects.costCents??'0')!=='0')return null;
 try{minuteNeedEffects('sleep',effects);}catch{return null;}
 return Object.freeze({effects:Object.freeze(effects),key:JSON.stringify(Object.entries(effects).sort(([a],[b])=>a<b?-1:a>b?1:0))});
}
export const quietSleepMinute=entry=>entry.sleepLease?.minute??entry.record.minute;
export function deferQuietSleep(entry,until,descriptor,interval){
 if(!descriptor||entry.kind!=='compact'||entry.idleElapsed!==0)return null;
 const {record,continuity,sleepLease}=entry,a=record.activity,from=quietSleepMinute(entry);
 check(validMinute(until)&&until===from+interval,'INVALID_QUIET_SLEEP_WINDOW');
 if(!a||a.id!=='sleep'||a.practicePercent!==0||Object.keys(a).length!==4||
  a.secondary||record.place===null||record.position.node!==record.place||
  continuity.food!==null||continuity.event!==null||continuity.modules?.events!==false)return null;
 const deadline=sleepLease?.deadline??Math.min(a.end,nextBoundary(record.minute,MINUTES_PER_DAY)??a.end,
  record.minute+MINUTES_PER_WEEK);
 if(sleepLease&&sleepLease.descriptor.key!==descriptor.key)return null;
 if(until>=deadline)return null;
 // A new lease must cover at least two interior observations; a lone
 // deferred boundary would just move work to a later call.
 if(!sleepLease&&until+interval>=deadline)return null;
 return {...entry,sleepLease:{minute:until,deadline,descriptor:sleepLease?.descriptor??descriptor}};
}
export function quietSleepReport(elapsed){
 return {elapsed,paid:0,walkedMeters:0,automaticWaterMinutes:0,agendaDecisions:0,
  activityMinutes:{sleep:elapsed},ledger:{}};
}
// Non-mutating projection. Reads may request this without publishing;
// promotion or the next ordinary advance adopts the returned record.
// No replay of a receipt: every deferred slice already reported its
// elapsed sleep. A lease ends strictly before midnight, so monthly
// payroll can advance its unpaid interval but cannot settle a payment.
export function materializeQuietSleep(entry){
 const lease=entry.sleepLease;
 if(!lease)return entry;
 const {record,continuity}=entry,{minute,deadline,descriptor}=lease,elapsed=minute-record.minute;
 check(entry.kind==='compact'&&record.activity?.id==='sleep'&&elapsed>0&&elapsed<=MINUTES_PER_WEEK&&minute<deadline,
  'INVALID_QUIET_SLEEP_ANCHOR');
 const needs=advanceMinuteNeeds(record.needs,{id:'sleep',from:record.minute,to:minute,elapsed,completed:false},descriptor.effects);
 const nextContinuity=continuity.modules.learning?{...continuity,...advanceReducedIdleLearning(continuity,elapsed)}:continuity;
 let payroll={};
 if(record.monthlyPayroll){
  const p=advanceMonthlyPayroll(record.monthlyPayroll,record.moneyCents,{from:record.minute,to:minute,paidMinutes:0});
  check(p.receipt===null&&p.cashEntries.length===0&&p.accrual===null&&p.liquidCents===record.moneyCents,'INVALID_QUIET_SLEEP_PAYROLL');
  payroll={monthlyPayroll:p.state};
 }
 const {sleepLease:ignored,...rest}=entry;
 return {...rest,record:{...record,minute,needs,...payroll},continuity:nextContinuity};
}

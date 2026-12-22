import {initial,load,step,move,decide,activities,plannedAt,dayIndex,defaultWeek,executeDomesticHour} from '../engine.mjs';
import {advanceDomestic,planDomestic,hasPreparedMeal,recipes} from '../domain/domestic.mjs';
import {planProvision} from './provisioning.mjs';
import {availableQuantity} from '../domain/inventory.mjs';
import {menuSummary,configureMenu} from '../domain/menu.mjs';
import {world} from '../world.mjs';
import {needKeys as needs} from '../domain/needs.mjs';
import {confirmedRoutineWeek,routineScheduleMatches,validRoutineSchedule} from '../domain/routines.mjs';
import {hourToMinute,nextRoutineMonday} from '../domain/clock.mjs';
import {economyRules,validMoney,canAfford,settleHour,settleOpportunity,differenceCents} from '../domain/economy.mjs';
const requireValue=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code})};
const validIndex=(v,max)=>Number.isInteger(v)&&v>=0&&v<max;
const routineEdits=new Set(['routine.set','routine.copyWorkdays','routine.restore','routine.applyWeek']);
export function assertState(s){
 requireValue(s&&s.version===6,'STATE_VERSION');
 requireValue(s.seed===world.seed,'STATE_SEED');
 requireValue(validMoney(s.moneyCents),'STATE_MONEY');
 requireValue(Number.isSafeInteger(s.hour)&&s.hour>=0&&s.hour<=100_000_000,'STATE_CLOCK');
 requireValue(Array.isArray(s.seen)&&new Set(s.seen).size===s.seen.length,'STATE_EVENT_HISTORY');
 requireValue(s.event===null||s.seen.includes(s.event),'STATE_PENDING_EVENT');
 try{load(JSON.stringify(s))}catch(e){throw Object.assign(new Error('Invalid state: '+e.message),{code:'STATE_SCHEMA'})}
 return true;
}
export function createTraceBuffer(limit=200){
 requireValue(Number.isInteger(limit)&&limit>0&&limit<=10000,'TRACE_LIMIT');
 const items=[];return Object.freeze({append(records){for(const r of records){items.push(structuredClone(r));if(items.length>limit)items.shift()}},read(){return structuredClone(items)},clear(){items.length=0}});
}
function trace(before,after,command,target,code,domesticCommand=null,configuredDomestic=null){
 const implicitMeal=after.hour>before.hour&&before.domestic!==null&&after.last?.actual==='eat';
 const action=domesticCommand??(implicitMeal?{type:'domestic.eat'}:null);
 const plan=action?planDomestic(before.domestic,action,before.hour,before.place):null;
 const elapsed=after.hour>before.hour;
 const expectedDomestic=elapsed&&before.domestic!==null?advanceDomestic(plan?plan.domestic:before.domestic,after.hour):null;
 requireValue(JSON.stringify(after.domestic)===JSON.stringify(expectedDomestic?expectedDomestic.domestic:configuredDomestic??before.domestic),'INVENTORY_CONSERVATION');
 const inventoryLedger=[...(plan?[plan.receipt]:[]),...(expectedDomestic?.receipts??[])];
 const settlement=after.hour>before.hour
   ?settleHour(before.moneyCents,after.last.actual,plan?plan.activity:activities[after.last.actual],after.hour)
   :command==='event.resolve'
     ?settleOpportunity(before.moneyCents,before.event,target==='accept')
     :{balance:before.moneyCents,entries:[]};
 // Reconcile the actual resulting state against the expected movements; this
 // does not mutate or post again. Any inconsistency rejects the whole command.
 requireValue(settlement.balance===after.moneyCents,'MONEY_CONSERVATION');
 const delta={moneyCents:differenceCents(after.moneyCents,before.moneyCents),needs:Object.fromEntries(needs.map(k=>[k,after[k]-before[k]])),skills:Object.fromEntries(Object.keys(before.skills).map(k=>[k,after.skills[k]-before.skills[k]]))};
 return {actor:'p',hourBefore:before.hour,hourAfter:after.hour,command,target,code,planned:after.hour>before.hour?after.last?.planned??null:null,actual:after.hour>before.hour?after.last?.actual??null:null,detail:after.hour>before.hour?after.last?.detail??'':'',placeBefore:before.place,placeAfter:after.place,eventBefore:before.event,eventAfter:after.event,delta,moneyLedger:settlement.entries,inventoryLedger,
  ...(before.routineSchedule&&!after.routineSchedule&&command!=='routine.cancelScheduledWeek'?{routineActivation:{name:before.routineSchedule.name,at:before.routineSchedule.at,appliedAt:hourToMinute(after.hour)}}:{})};
}
function outcome(before,after){if(after===before)return 'NO_CHANGE';if(after.last?.actual==='travel')return 'TRAVEL';if(after.last?.planned!==after.last?.actual)return 'SUBSTITUTED';return 'OK'}
export function executeCommand(state,command,{traceLimit=200}={}){
 let records=[],count=0,attemptedHour=null;
 function push(r){count++;records.push(r);if(records.length>traceLimit)records.shift()}
 function check(next){assertState(next);return next}
 try{
  requireValue(Number.isInteger(traceLimit)&&traceLimit>=1&&traceLimit<=10000,'TRACE_LIMIT');
  assertState(state);requireValue(command&&typeof command==='object'&&typeof command.type==='string','COMMAND_INVALID');
  let next=structuredClone(state),code='OK';
  function tick(action,automatic=false){
   attemptedHour=next.hour;const before=next;
   // An opt-in automatic menu may defer flexible routine activities, never
   // manual commands or protected work/sleep/hygiene/travel slots.
   const menu=before.domestic?.menu;
   if(automatic&&menu?.mode==='automatic'&&['rest','eat','study','train','social'].includes(action)){
    const hasFood=hasPreparedMeal(before.domestic,before.hour);
    const care=before.hydration<20?'water':hasFood&&(action==='eat'||before.satiety<30)?'eat':before.energy<15?'sleep':null;
    if(care){
     const candidate=step(before,care);
     check(candidate);requireValue(candidate.hour===before.hour+1,'TIME_CONSERVATION');
     push(trace(before,candidate,command.type,action,'AUTO_CARE'));next=candidate;return;
    }
    const summary=menuSummary(menu,before.hour);
    // Replenish a reserve, not every single consumed portion. A batch can
    // cover today's and tomorrow's planned meals within its 48-hour shelf
    // life, capped by the recipe's real maximum. Keep the daily target as
    // the reorder threshold so a sufficient reserve does not displace leisure.
    const ready=availableQuantity(before.domestic.pantry,'meal',before.hour);
    const target=Math.min(recipes['rice-vegetables'].maxPortions,
      summary.targetPortions+summary.dailyTargets[dayIndex(before.hour+24)]);
    const first=ready<summary.targetPortions
      ?planProvision(before,{targetPortions:target,budgetCents:summary.remainingCents}).commands[0]
      :undefined;
    if(first){
     const candidate=first.type==='move'?move(before,first.id):executeDomesticHour(before,first);
     check(candidate);requireValue(candidate.hour===before.hour+1,'TIME_CONSERVATION');
     push(trace(before,candidate,command.type,action,'AUTO_PROVISION',first.type==='move'?null:first));next=candidate;return;
    }
   }
   const candidate=step(before,action);
   check(candidate);requireValue(candidate.hour===before.hour+1,'TIME_CONSERVATION');
   push(trace(before,candidate,command.type,action,outcome(before,candidate)));next=candidate;
  }
  if(next.routineSchedule&&routineEdits.has(command.type))requireValue(false,'ROUTINE_SCHEDULE_EXISTS');
  switch(command.type){
   case 'advance': {
    requireValue(Number.isInteger(command.hours)&&command.hours>=1&&command.hours<=8760,'INVALID_DURATION');
    for(let i=0;i<command.hours&&!next.event;i++)tick(plannedAt(next),true);
    if(next.event)code='EVENT_PENDING';
    break;
   }
   case 'activity':
    requireValue(Object.hasOwn(activities,command.id),'UNKNOWN_ACTIVITY');
    requireValue(!next.event,'EVENT_PENDING');tick(command.id);break;
   case 'move': {
    requireValue(world.places.some(p=>p.id===command.id),'UNKNOWN_PLACE');requireValue(!next.event,'EVENT_PENDING');
    if(next.place===command.id){code='ALREADY_THERE';break}
    attemptedHour=next.hour;const before=next;next=check(move(next,command.id));requireValue(next.hour===before.hour+1,'TIME_CONSERVATION');push(trace(before,next,command.type,command.id,'TRAVEL'));break;
   }
   case 'event.resolve': {
    requireValue(typeof command.accept==='boolean','INVALID_DECISION');requireValue(next.event!==null,'NO_EVENT');
    requireValue(!command.accept||canAfford(next.moneyCents,economyRules.opportunityCost),'INSUFFICIENT_FUNDS');
    const before=next;next=check(decide(next,command.accept));requireValue(next.event===null&&next.hour===before.hour,'EVENT_CONTRACT');push(trace(before,next,command.type,command.accept?'accept':'reject','OK'));break;
   }
   case 'domestic.buy':
   case 'domestic.store':
   case 'domestic.cook':
   case 'domestic.eat': {
    requireValue(!next.event,'EVENT_PENDING');attemptedHour=next.hour;const before=next;
    next=check(executeDomesticHour(before,command));requireValue(next.hour===before.hour+1,'TIME_CONSERVATION');
    push(trace(before,next,command.type,command.recipe??command.product??'meal','OK',command));break;
   }
   case 'menu.configure': {
    requireValue(next.domestic!==null,'DOMESTIC_DISABLED');
    next.domestic.menu=configureMenu(next.domestic.menu,command,next.hour);
    push(trace(state,next,command.type,command.mode,'OK',null,next.domestic));break;
   }
   // Hourly actions are atomic. At this boundary there is no unfinished
   // slot, but an unresolved event must still retain its decision.
   case 'routine.applyWeek':
    requireValue(!next.event,'EVENT_PENDING');
    next.week=confirmedRoutineWeek(state.week,command.week,command.expectedWeek,activities,command.expectedHour===state.hour);
    push(trace(state,next,command.type,null,'OK'));break;
   case 'routine.scheduleWeek': {
    requireValue(!next.routineSchedule,'ROUTINE_SCHEDULE_EXISTS');requireValue(!next.event,'EVENT_PENDING');
    const week=confirmedRoutineWeek(state.week,command.week,command.expectedWeek,activities,command.expectedHour===state.hour);
    const createdAt=hourToMinute(state.hour),at=nextRoutineMonday(createdAt);
    requireValue(at!==null,'CLOCK_HORIZON');
    const q={version:1,createdAt,at,name:command.name,week};
    requireValue(validRoutineSchedule(q,createdAt,activities),'INVALID_ROUTINE_SCHEDULE');
    next.routineSchedule=q;push(trace(state,next,command.type,q.name,'OK'));break;
   }
   case 'routine.cancelScheduledWeek': {
    const q=next.routineSchedule;requireValue(!!q,'NO_ROUTINE_SCHEDULE');
    requireValue(routineScheduleMatches(q,command,activities),'ROUTINE_PREVIEW_STALE');
    delete next.routineSchedule;push(trace(state,next,command.type,q.name,'OK'));break;
   }
   case 'routine.set':
    requireValue(validIndex(command.day,7)&&validIndex(command.hour,24),'INVALID_SLOT');requireValue(Object.hasOwn(activities,command.id),'UNKNOWN_ACTIVITY');
    next.week[command.day][command.hour]=command.id;push(trace(state,next,command.type,command.day+':'+command.hour+':'+command.id,'OK'));break;
   case 'routine.copyWorkdays':
    requireValue(validIndex(command.day,7),'INVALID_DAY');{const template=[...next.week[command.day]];for(let i=0;i<5;i++)next.week[i]=[...template]}
    push(trace(state,next,command.type,String(command.day),'OK'));break;
   case 'routine.restore':
    next.week=defaultWeek();push(trace(state,next,command.type,null,'OK'));break;
   default:throw Object.assign(new Error('Unknown command'),{code:'UNKNOWN_COMMAND'});
  }
  check(next);
  return {ok:true,code,state:next,trace:records,traceCount:count,traceDropped:count-records.length};
 }catch(e){return {ok:false,code:e.code||'INTERNAL_ERROR',error:e.message,attemptedHour,state,trace:[],traceCount:0,traceDropped:0}}
}
export function replay(start,commands){requireValue(Array.isArray(commands)&&commands.length<=1000,'REPLAY_LIMIT');let state=structuredClone(start);assertState(state);const outcomes=[];for(const cmd of commands){const r=executeCommand(state,cmd);outcomes.push({ok:r.ok,code:r.code,trace:r.trace,traceDropped:r.traceDropped});if(!r.ok)break;state=r.state}return {state,outcomes,ok:outcomes.every(r=>r.ok)}}

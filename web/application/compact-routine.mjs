// #38 H2b: isolated compact routine scheduler for pedestrian individuals.
// The ordinary engine is the oracle; this laboratory has no shared social
// reservations, persistent mixed world, skill simulation or public save.
// It uses the same planner, exact integer physiology, physical routes and
// cents, but settles payroll per span and stores no per-minute receipts.
import {validMinute,addMinutes,nextBoundary,MINUTES_PER_DAY,MINUTES_PER_WEEK} from '../domain/clock.mjs';
import {validateTimeline} from '../domain/timeline.mjs';
import {validMoney,canAfford,settlePaidMinutes,settleMinuteEnd} from '../domain/economy.mjs';
import {validateMonthlyPayroll,advanceMonthlyPayroll} from '../domain/monthly-payroll.mjs';
import {validateNpcFood,prepareNpcMeal,consumeNpcMeal} from '../domain/npc-food.mjs';
import {foodBankRules} from '../domain/food-bank.mjs';
import {advanceMinuteNeeds,validateMinuteNeeds,minuteNeedEffects} from '../domain/minute-needs.mjs';
import {secondaryAvailable,automaticHydrationThreshold} from '../domain/secondary-actions.mjs';
import {planMinuteRoutine} from '../domain/minute-routines.mjs';
import {planWalking,walkingProgress,validateWalkingState,nodePosition,travelSpeeds} from '../domain/walking.mjs';
import {activityAllowedAtPlace} from '../domain/district.mjs';
import {createHybridEventCalendar,hybridPhase} from './hybrid-event-calendar.mjs';
import {validateMinuteLearning} from '../domain/learning.mjs';
import {advanceReducedLearningSpan} from '../domain/compact-learning.mjs';

const supported=new Set(['sleep','rest','work','study','train','social','travel','eat','hygiene','water','aid.collect']);
const discrete=new Set(['eat','hygiene','water']);
const siteKeys=['residenceUnit','workplace','studyPlace','socialPlace','trainingPlace'];
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const clone=x=>structuredClone(x);
// Internal read-only adapter for routine and social consent decisions.
// Do not expose its referenced fields to mutable external consumers.
export function actorView(record,pool){
 return {...record.sites,timeline:{minute:record.minute,activity:record.activity},place:record.place,
  mobility:{version:1,position:record.position},food:null,event:null,
  week:pool.template(record.agendaId).week,servedSlot:record.servedSlot,
  needs:record.needs,moneyCents:record.moneyCents,payrollRemainder:record.payrollRemainder,
  ...(Object.hasOwn(record,'monthlyPayroll')?{monthlyPayroll:record.monthlyPayroll}:{}),
  ...(Object.hasOwn(record,'npcFood')?{npcFood:record.npcFood}:{})};
}
function allowedActivity(a,catalog){
 if(a===null)return true;
 return supported.has(a.id)&&Object.hasOwn(catalog,a.id)&&
  integer(a.practicePercent,0,100)&&
  Object.keys(a).every(key=>['id','start','end','practicePercent','routineSlot','destination','route'].includes(key))&&
  (a.id==='travel'?a.route?.mode==='walk'&&typeof a.destination==='string':!Object.hasOwn(a,'route')&&!Object.hasOwn(a,'destination'))&&
  (!Object.hasOwn(a,'routineSlot')||discrete.has(a.id)&&a.routineSlot===Math.floor(a.start/60));
}
function validateRecord(r,pool,catalog){
 check(r&&typeof r.id==='string'&&r.id.length>0&&r.id.length<=128&&validMinute(r.minute)&&
  validMoney(r.moneyCents)&&integer(r.payrollRemainder,0,59)&&
  (r.servedSlot===null||integer(r.servedSlot,0,Math.floor(r.minute/60)))&&
  r.sites&&Object.keys(r.sites).every(k=>siteKeys.includes(k))&&allowedActivity(r.activity,catalog),
  'INVALID_COMPACT_RESIDENT');
 if(Object.hasOwn(r,'monthlyPayroll')){
  validateMonthlyPayroll(r.monthlyPayroll);
  check(r.monthlyPayroll.throughMinute===r.minute&&r.payrollRemainder===0,'MONTHLY_PAYROLL_CLOCK');
 }
 if(Object.hasOwn(r,'npcFood')){
  validateNpcFood(r.npcFood,r.minute);
  if(r.activity?.id==='eat')check(r.npcFood.reserve>0,'NPC_FOOD_UNAVAILABLE');
 }
 if(r.activity?.id==='aid.collect')check(r.npcFood&&r.activity.end-r.activity.start===foodBankRules.visitMinutes&&r.activity.practicePercent===0,'AID_VISIT_TIME');
 validateTimeline({minute:r.minute,activity:r.activity});validateMinuteNeeds(r.needs);
 const view=actorView(r,pool);validateWalkingState(view);
 if(r.activity)check(activityAllowedAtPlace(view,r.activity.id,catalog[r.activity.id]),'WRONG_LOCATION');
 return r;
}
// Only canonical walking NPCs without an active secondary or pending
// incident qualify. Project selected fields explicitly, not a purported
// lossless save. The caller retains identity, relationships and full
// detailed history outside this isolated experiment.
export function compactRoutineResident(id,actor,pool,catalog){
 if(actor.food!==null||actor.event!==null||actor.modules?.events!==false||
  !actor.mobility||actor.mobility.version!==1||Object.keys(actor.mobility).length!==2||
  !Object.hasOwn(actor.mobility,'position')||!allowedActivity(actor.timeline.activity,catalog))return null;
 const sites=Object.fromEntries(siteKeys.filter(k=>Object.hasOwn(actor,k)).map(k=>[k,actor[k]]));
 const r={id,agendaId:pool.intern(actor.week),minute:actor.timeline.minute,place:actor.place,
  position:clone(actor.mobility.position),activity:clone(actor.timeline.activity),servedSlot:actor.servedSlot,
  sites,needs:clone(actor.needs),moneyCents:actor.moneyCents,payrollRemainder:actor.payrollRemainder,
  ...(Object.hasOwn(actor,'monthlyPayroll')?{monthlyPayroll:clone(actor.monthlyPayroll)}:{}),
  ...(Object.hasOwn(actor,'npcFood')?{npcFood:clone(actor.npcFood)}:{})};
 return validateRecord(r,pool,catalog);
}
export function compactRoutinePosition(record){
 return record.activity?.id==='travel'?walkingProgress(record.activity.route,record.minute-record.activity.start).position:{...record.position};
}
function begin(r,pool,catalog,durations,report){
 const view=actorView(r,pool),p=planMinuteRoutine(view,catalog,durations),a=catalog[p.id];
 check(supported.has(p.id)&&a&&integer(p.duration,1,MINUTES_PER_WEEK),'COMPACT_DETAILED_REQUIRED');
 check(activityAllowedAtPlace(view,p.id,a)&&canAfford(r.moneyCents,r.npcFood&&p.id==='eat'?'0':a.costCents??'0'),'COMPACT_DETAILED_REQUIRED');
 if(r.npcFood&&p.id==='eat'){
  const meal=prepareNpcMeal(r.npcFood,r.moneyCents,r.minute);
  r.npcFood=meal.state;r.moneyCents=meal.liquidCents;addLedger(report,meal.receipts);
 }
 const activity={id:p.id,start:r.minute,end:addMinutes(r.minute,p.duration),practicePercent:p.id==='work'||a.skill?100:0};
 if(Object.hasOwn(p,'routineSlot'))activity.routineSlot=p.routineSlot;
 if(p.id==='travel'){
  check(p.mode==='walk','COMPACT_DETAILED_REQUIRED');
  const route=planWalking(r.position,p.destination);
  check(route.duration===p.duration&&route.duration>0,'COMPACT_ROUTE_MISMATCH');
  activity.destination=p.destination;activity.route=route;r.place=null;
 }
 r.activity=activity;report.agendaDecisions++;
}
function nextSpan(r,pool,catalog,until,automaticHydration){
 const a=r.activity,from=r.minute,descriptor=catalog[a.id];
 let to=Math.min(until,a.end,nextBoundary(from,MINUTES_PER_DAY)??until),drink=false;
 // A compatible automatic drink is a real one-minute secondary effect.
 // Otherwise use the exact first strict threshold crossing; its next
 // minute may drink. Sleep/walking/discrete care cannot drink concurrently.
 if(automaticHydration&&secondaryAvailable(actorView(r,pool),'water')){
  if(r.needs.hydration<automaticHydrationThreshold){to=from+1;drink=true;}
  else{
   const rate=minuteNeedEffects(a.id,descriptor).continuous.hydration;
   if(rate<0)to=Math.min(to,from+Math.floor((r.needs.hydration-automaticHydrationThreshold)/(-rate))+1);
  }
 }
 check(to>from&&to<=until&&to<=a.end,'INVALID_COMPACT_FRONTIER');
 return {to,drink};
}
function addLedger(report,entries){
 for(const e of entries){
  // Conservation ledger by reason, not the detailed engine's individual
  // minute receipts. Do not retain potentially millions of receipt rows.
  report.ledger[e.reason]=(BigInt(report.ledger[e.reason]??'0')+BigInt(e.deltaCents)).toString();
 }
}
function settle(r,to,drink,catalog,report){
 const a=r.activity,descriptor=catalog[a.id],from=r.minute,elapsed=to-from,completed=to===a.end;
 const paidMinutes=descriptor.incomeCents?elapsed:0;
 // Same order: continuous/discrete physiology, earned wages, completion
 // cost, then midnight housing. The span cannot cross an interior midnight.
 const needs=advanceMinuteNeeds(r.needs,{id:a.id,from,to,elapsed,completed},descriptor,
  drink?{id:'water',activity:catalog.water}:null);
 let balance=r.moneyCents;
 if(r.monthlyPayroll){
  // Midnight is already a span frontier, so no monthly due date can
  // lie inside this interval. Use exactly the granular payroll kernel.
  const pay=advanceMonthlyPayroll(r.monthlyPayroll,balance,{from,to,paidMinutes,practiceMinutes:0,
   hourlyRateCents:descriptor.incomeCents??'0'});
  r.monthlyPayroll=pay.state;balance=pay.liquidCents;addLedger(report,pay.cashEntries);
  const p=report.payroll??={accruedCents:'0',paidCents:'0'};
  p.accruedCents=(BigInt(p.accruedCents)+BigInt(pay.accrual?.amountCents??'0')).toString();
  p.paidCents=(BigInt(p.paidCents)+BigInt(pay.receipt?.amountCents??'0')).toString();
 }else{
  const pay=settlePaidMinutes(balance,{elapsedMinutes:elapsed,paidMinutes,practiceMinutes:0,
   hourlyRateCents:descriptor.incomeCents??'0',remainder:r.payrollRemainder});
  balance=pay.balance;r.payrollRemainder=pay.remainder;addLedger(report,pay.entries);
 }
 const end=settleMinuteEnd(balance,a.id,r.npcFood&&a.id==='eat'?{...descriptor,costCents:'0'}:descriptor,to,completed);
 if(completed&&r.npcFood&&a.id==='eat')r.npcFood=consumeNpcMeal(r.npcFood,to);
 r.needs=needs;r.moneyCents=end.balance;r.minute=to;
 addLedger(report,end.entries);
 report.elapsed+=elapsed;report.paid+=paidMinutes;
 report.activityMinutes[a.id]=(report.activityMinutes[a.id]??0)+elapsed;
 if(drink)report.automaticWaterMinutes++;
 if(a.id==='travel'){
  const speed=travelSpeeds.walk;
  report.walkedMeters+=Math.min(a.route.meters,(to-a.start)*speed)-Math.min(a.route.meters,(from-a.start)*speed);
  if(completed){r.place=a.destination;r.position=nodePosition(a.destination);}
 }
 if(completed){
  if(Object.hasOwn(a,'routineSlot'))r.servedSlot=a.routineSlot;
  r.activity=null;
 }
}
const reportFor=()=>({elapsed:0,paid:0,walkedMeters:0,automaticWaterMinutes:0,agendaDecisions:0,
 activityMinutes:{},ledger:{}});
// One next event per resident. No periodic population scans. One start
// pass and one final validation pass; every intermediate event processes
// only its owner. All mutations are private; on any unsupported or failed
// action throw without publishing partial state or mutating input.
export function advanceCompactRoutines(initial,pool,catalog,durations,until,{automaticHydration=true,learningById=null}={}){
 check(Array.isArray(initial)&&initial.length>0&&typeof automaticHydration==='boolean','INVALID_COMPACT_COHORT');
 const from=initial[0].minute;
 check(validMinute(from)&&validMinute(until)&&until>=from&&until-from<=MINUTES_PER_WEEK,'INVALID_COMPACT_WINDOW');
 const residents=new Map(),reports=new Map(),pending=new Map(),calendar=createHybridEventCalendar(from);
 const metrics={residentCount:initial.length,agendaDecisions:0,frontierDispatches:0,peakPending:0};
 const learning=new Map();
 if(learningById!==null){
  check(learningById instanceof Map,'INVALID_COMPACT_LEARNING_MAP');
  const ids=new Set(initial.map(r=>r.id));
  for(const [id,value] of learningById){
   check(ids.has(id),'UNKNOWN_COMPACT_LEARNING_ID');validateMinuteLearning(value);
   learning.set(id,clone({skills:value.skills,memory:value.memory,idle:value.idle}));
  }
  metrics.learning={spans:0,blocks:0,exactPracticeMinutes:0,practicedMinutes:0};
 }
 function schedule(r){
  if(r.minute===until)return;
  const report=reports.get(r.id);
  if(!r.activity)begin(r,pool,catalog,durations,report);
  const span=nextSpan(r,pool,catalog,until,automaticHydration);
  pending.set(r.id,span);
  calendar.schedule({key:'resident:'+r.id,actorId:r.id,minute:span.to,phase:hybridPhase.settle,kind:'compact-span'});
  metrics.peakPending=Math.max(metrics.peakPending,pending.size);
 }
 for(const source of initial){
  check(source.minute===from&&!residents.has(source.id),'INVALID_COMPACT_COHORT');
  const r=validateRecord(clone(source),pool,catalog);
  residents.set(r.id,r);reports.set(r.id,reportFor());schedule(r);
 }
 for(let e=calendar.takeNext(until);e;e=calendar.takeNext(until)){
  const r=residents.get(e.actorId),span=pending.get(e.actorId);
  check(r&&span&&span.to===e.minute,'INVALID_COMPACT_EVENT');
  pending.delete(e.actorId);metrics.frontierDispatches++;
  if(learning.has(r.id)){
   const result=advanceReducedLearningSpan(learning.get(r.id),r.needs,r.activity,catalog[r.activity.id],r.minute,e.minute);
   learning.set(r.id,result.learning);metrics.learning.spans++;
   for(const k of ['blocks','exactPracticeMinutes','practicedMinutes'])metrics.learning[k]+=result.metrics[k];
  }
  settle(r,e.minute,span.drink,catalog,reports.get(r.id));
  schedule(r);
 }
 check(pending.size===0&&calendar.size===0,'UNSETTLED_COMPACT_EVENT');
 for(const source of initial){
  const r=residents.get(source.id),report=reports.get(source.id);
  validateRecord(r,pool,catalog);
  check(r.minute===until&&report.elapsed===until-from&&
   Object.values(report.activityMinutes).reduce((a,b)=>a+b,0)===report.elapsed,'COMPACT_TIME_CONSERVATION');
  check(Object.values(report.ledger).reduce((a,b)=>a+BigInt(b),0n)===BigInt(r.moneyCents)-BigInt(source.moneyCents),
   'COMPACT_MONEY_CONSERVATION');
  if(r.npcFood)check(BigInt(r.npcFood.totalSpentCents)-BigInt(source.npcFood.totalSpentCents)===-BigInt(report.ledger['npc.food.purchase']??'0'),'NPC_FOOD_MONEY_CONSERVATION');
  if(r.monthlyPayroll){
   const p=report.payroll??{accruedCents:'0',paidCents:'0'};
   check(BigInt(r.monthlyPayroll.pendingCents)-BigInt(source.monthlyPayroll.pendingCents)===BigInt(p.accruedCents)-BigInt(p.paidCents)&&
    BigInt(report.ledger['payroll.payment']??'0')===BigInt(p.paidCents),'COMPACT_PAYROLL_CONSERVATION');
  }
  metrics.agendaDecisions+=report.agendaDecisions;
 }
 return {minute:until,residents:[...residents.values()],reports:Object.fromEntries(reports),metrics,
  ...(learningById===null?{}:{learning:Object.fromEntries(learning)})};
}

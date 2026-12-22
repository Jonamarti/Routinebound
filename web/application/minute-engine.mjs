// #32 C3: explicit minute-native application laboratory. This is a separate
// save format, not a second clock attached to a live hourly save.
import {activities} from '../engine.mjs';
import {districtPlace,activityAllowedAtPlace,actorHomePlace,residenceForUnit,workplaceCapacity,studyPlaceCapacity,socialPlaceCapacity,trainingPlaceCapacity,actorMayUsePlace} from '../domain/district.mjs';
import {MINUTES_PER_WEEK,MAX_MINUTE,addMinutes,clockParts,validMinute,nextRoutineMonday} from '../domain/clock.mjs';
import {createTimeline,validateTimeline,startActivity,cancelActivity} from '../domain/timeline.mjs';
import {encodeMinuteNeeds,readMinuteNeeds,validateMinuteNeeds,advanceMinuteNeeds} from '../domain/minute-needs.mjs';
import {learningQuality} from '../domain/needs.mjs';
import {skillKeys,validateMinuteLearning,advanceLearningMinute,advanceIdleLearningMinutes} from '../domain/learning.mjs';
import {economyRules,validMoney,canAfford,settlePaidMinutes,settleMinuteEnd,settleTransitFare} from '../domain/economy.mjs';
import {createMonthlyPayroll,validateMonthlyPayroll,advanceMonthlyPayroll} from '../domain/monthly-payroll.mjs';
import {createNpcFood,validateNpcFood,prepareNpcMeal,consumeNpcMeal} from '../domain/npc-food.mjs';
import {moduleConfig,validateModules} from '../domain/modules.mjs';
import {discoverEvent,resolveEvent,eventIds} from '../domain/events.mjs';
import {defaultWeek,validDenseWeek} from '../domain/routines.mjs';
import {minutePlannedAt,planMinuteRoutine} from '../domain/minute-routines.mjs';
import {createMinuteFood,validateMinuteFood,configureMinuteFood,advanceMinuteFood,planMinuteFood,foodActions,foodDuration,preparedPortionsAt,quoteMinuteFoodCompletion,forecastMinuteFood} from '../domain/minute-food.mjs';
import {planFoodProvision,isFoodBlock} from '../domain/minute-food-plan.mjs';
import {createWalkingState,currentWalkingPosition,validateWalkingState,quotePhysicalTravel,nodePosition,bicycleRules,travelSpeeds,carAvailable,walkingProgress,canCancelTravel,validateActorScaleAccess} from '../domain/walking.mjs';
import {validTransportPreference} from '../domain/transport-policy.mjs';
import {carRules,createCar,consumeCarFuel,quoteCarRefuel} from '../domain/car.mjs';
import {validateFuelPolicy,configureFuelPolicy,quoteAutomaticFuel,recordAutomaticFuel} from '../domain/fuel-budget.mjs';
import {planFuelProvision} from '../domain/minute-fuel-plan.mjs';
import {validateBusPolicy,configureBusPolicy,automaticFareAllowed,recordAutomaticFare,busPolicyAt} from '../domain/bus-budget.mjs';
import {createPopulation,validatePopulation,npcActor,replaceNpcActor,expandPopulation,expandGeneratedNeighborhood,expandDistrictPopulation,expandCityPopulation,expandUrbanPopulation,expandScalePopulation,enableStudentEmployment,neighborhoodEnabled} from './minute-population.mjs';
import {conversationActivity,conversationDurations,quoteEncounter,quoteSecondaryEncounter,openEncounter,closeEncounter,validateEncounters,autonomousLeisureWindow} from './minute-encounters.mjs';
import {createWorldRelationships,validateWorldRelationships,applyWorldContact,applyNpcContact} from './world-relationships.mjs';
import {configureInitiative,validateInitiative,nextInitiativeBoundary,proposeInvitation,recordInvitation} from './social-initiative.mjs';
import {configureNpcSocial,validateNpcSocial,proposeNpcEncounters,reserveNpcEncounter,completeNpcEncounter,prepareNpcEncounterActor,npcSocialRules} from './npc-social.mjs';
import {npcIdentity} from '../domain/npc-identities.mjs';
import {isResidentialPlace} from '../domain/district.mjs';
import {npcSocialSessions,upgradeNpcSocial} from '../domain/npc-social-state.mjs';
import {stagePopulationBoundary} from './population-boundary.mjs';
import {exactActorHorizon} from './actor-event-horizon.mjs';
import {createNpcDraftScope} from './npc-draft-scope.mjs';
import {createWorldBoundaryPlan} from './event-queue.mjs';
import {foodBankRules} from '../domain/food-bank.mjs';
import {aidActivity,aidActivityId,validateWorldFoodBank,enableWorldFoodBank,authorizeFoodBankVisit,settleFoodBankBoundary,nextFoodBankBoundary,foodBankArrivals,planWorldNpcAid} from './food-bank-world.mjs';
import {attachSecondary,validateSecondary,minuteAttention,shouldDrinkDuringActivity} from '../domain/secondary-actions.mjs';

export const minuteDurations=Object.freeze({sleep:480,eat:25,hygiene:10,water:1,study:60,work:480,train:90,social:30,rest:60,travel:30});
const discrete=new Set(['eat','hygiene','water']);
const fixed=new Set([...discrete,'travel']);
export const minuteActivities=Object.freeze({...activities,...foodActions,[aidActivityId]:aidActivity,conversation:conversationActivity,'bicycle.buy':Object.freeze({label:'Comprar bicicleta',place:bicycleRules.shop,energy:-1,costCents:bicycleRules.costCents}),
 'car.buy':Object.freeze({label:'Comprar coche',place:carRules.shop,energy:-1,costCents:carRules.costCents}),
 'car.refuel':Object.freeze({label:'Repostar coche',place:carRules.fuelStation,energy:-1})});
const foodAction=(s,id)=>s.food!=null&&(id==='eat'||Object.hasOwn(foodActions,id));
const carAction=id=>id==='car.buy'||id==='car.refuel';
const carDuration=id=>id==='car.buy'?carRules.purchaseMinutes:carRules.refuelMinutes;
const actionFor=(s,id)=>(s.food!=null||s.npcFood)&&id==='eat'?{...activities.eat,costCents:'0'}:
 id==='travel'&&s.timeline.activity?.route?.mode==='bike'?{...activities.travel,energy:-4}:
 id==='travel'&&s.timeline.activity?.route?.mode==='car'?{...activities.travel,energy:-1}:
 id==='travel'&&s.timeline.activity?.route?.mode==='bus'&&walkingProgress(s.timeline.activity.route,s.timeline.minute-s.timeline.activity.start).phase!=='walk'?{...activities.travel,energy:-1}:
 id==='car.refuel'&&s.timeline.activity?.id==='car.refuel'?{...minuteActivities[id],costCents:quoteCarRefuel(s.mobility.car,s.timeline.activity.fuelLitres).costCents}:minuteActivities[id];
const foodParams=(id,cmd)=>id==='domestic.buy'?{quantities:structuredClone(cmd.quantities)}:id==='domestic.cook'?{quantity:cmd.quantity}:{};
const eligible=id=>id==='work'||Boolean(minuteActivities[id]?.skill);
const known=id=>Object.hasOwn(minuteDurations,id);
const knownActivity=(s,id)=>known(id)||id==='conversation'||((s.food!=null||s.npcFood)&&s.mobility!=null&&id===aidActivityId)||(s.food!=null&&Object.hasOwn(foodActions,id))||(s.mobility!=null&&(id==='bicycle.buy'||carAction(id)));
const validPlace=id=>!!districtPlace(id);
const validPercent=n=>Number.isSafeInteger(n)&&n>=0&&n<=100;
function check(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
function note(s,msg){s.log=[msg,...s.log].slice(0,60);}
// Explicit, one-way lab activation. Transfer only the unpaid fractional
// carry; cash already credited under the old policy is never recreated.
function activateMonthly(actor,minute,payDay){
 check(!Object.hasOwn(actor,'monthlyPayroll'),'MONTHLY_PAYROLL_ALREADY_ENABLED');
 actor.monthlyPayroll=createMonthlyPayroll({minute,payDay,remainder:actor.payrollRemainder});
 actor.payrollRemainder=0;return actor;
}
export function createMinuteGame({profile='full',residenceUnit,workplace,studyPlace,socialPlace,trainingPlace,place=actorHomePlace({residenceUnit}),minute=0,week=defaultWeek(),food=false,walking=false,population=false}={}){
 const zero=()=>Object.fromEntries(skillKeys.map(k=>[k,0]));
 const s={version:'minute-lab-2',timeline:createTimeline(minute),place,
  week:structuredClone(week),servedSlot:null,food:food?createMinuteFood(minute):null,
  mobility:walking?createWalkingState(place):null,
  needs:encodeMinuteNeeds(),moneyCents:economyRules.initialBalance,payrollRemainder:0,
  skills:zero(),memory:zero(),idle:zero(),modules:moduleConfig(profile),
  event:null,seen:[],log:[],...(residenceUnit===undefined?{}:{residenceUnit}),...(workplace===undefined?{}:{workplace}),...(studyPlace===undefined?{}:{studyPlace}),...(socialPlace===undefined?{}:{socialPlace}),...(trainingPlace===undefined?{}:{trainingPlace})};
 if(population){check(walking,'MOBILITY_DISABLED');s.population=createPopulation(minute,createMinuteGame);s.relationships=createWorldRelationships(minute);}
 validateMinuteGame(s);return s;
}
function validateMinuteActor(s,npcDraft=null,metrics=null){
 check(s&&s.version==='minute-lab-2'&&!Object.hasOwn(s,'hour'),'MINUTE_SAVE_VERSION');
 if(Object.hasOwn(s,'residenceUnit')||Object.hasOwn(s,'workplace')||Object.hasOwn(s,'studyPlace')||Object.hasOwn(s,'socialPlace')||Object.hasOwn(s,'trainingPlace')){
  // Assigned sites are currently for individual pedestrian NPCs; the
  // domestic inventory and fuel planners retain Alex's original sites.
  check(s.mobility!=null&&s.food===null&&!s.population&&(!Object.hasOwn(s,'residenceUnit')||!!residenceForUnit(s.residenceUnit))&&(!Object.hasOwn(s,'workplace')||workplaceCapacity(s.workplace)>0)&&(!Object.hasOwn(s,'studyPlace')||studyPlaceCapacity(s.studyPlace)>0)&&(!Object.hasOwn(s,'socialPlace')||socialPlaceCapacity(s.socialPlace)>0)&&(!Object.hasOwn(s,'trainingPlace')||trainingPlaceCapacity(s.trainingPlace)>0),'INVALID_ACTOR_SITES');
 }
 validateTimeline(s.timeline);validateSecondary(s);validateMinuteNeeds(s.needs);validateMinuteLearning(s);
 validateModules(s.modules);
 if(s.food!=null)validateMinuteFood(s.food,s.timeline.minute);
 if(Object.hasOwn(s,'npcFood')){
  check(s.food===null&&!s.population,'NPC_FOOD_PROFILE');
  validateNpcFood(s.npcFood,s.timeline.minute);
  if(s.timeline.activity?.id==='eat')check(s.npcFood.reserve>0,'NPC_FOOD_UNAVAILABLE');
 }
 const validateWeek=week=>validDenseWeek(week,minuteDurations);
 const validWeek=npcDraft?npcDraft.validateWeek(s.week,validateWeek,metrics):validateWeek(s.week);
 if(metrics&&!npcDraft)metrics.npcDenseWeekChecks++;
 check(validWeek&&(s.servedSlot===null||
  (Number.isSafeInteger(s.servedSlot)&&s.servedSlot>=0&&s.servedSlot<=clockParts(s.timeline.minute).legacyHour)),'MINUTE_ROUTINE');
 if(s.mobility!=null){validateWalkingState(s);validateFuelPolicy(s);validateBusPolicy(s);}else check(validPlace(s.place),'MINUTE_PLACE');
 validateActorScaleAccess(s);
 check(validMoney(s.moneyCents)&&Number.isInteger(s.payrollRemainder)&&s.payrollRemainder>=0&&s.payrollRemainder<60,'MINUTE_STATE');
 if(Object.hasOwn(s,'monthlyPayroll')){
  validateMonthlyPayroll(s.monthlyPayroll);
  check(s.monthlyPayroll.throughMinute===s.timeline.minute&&s.payrollRemainder===0,'MONTHLY_PAYROLL_CLOCK');
 }
 check(Array.isArray(s.seen)&&s.seen.every(id=>eventIds.includes(id))&&new Set(s.seen).size===s.seen.length&&
  (s.event===null||(s.modules.events&&s.seen.includes(s.event))),'MINUTE_EVENTS');
 check(Array.isArray(s.log)&&s.log.every(x=>typeof x==='string')&&s.log.length<=60,'MINUTE_LOG');
 const a=s.timeline.activity;
 if(a!==null){
  check(knownActivity(s,a.id)&&validPercent(a.practicePercent)&&
   (eligible(a.id)||a.practicePercent===0)&&a.end-a.start<=MINUTES_PER_WEEK&&
   (!fixed.has(a.id)||(s.mobility!=null&&a.id==='travel')||a.end-a.start===minuteDurations[a.id]),'MINUTE_ACTIVITY');
  if(a.id===aidActivityId)check(a.end-a.start===foodBankRules.visitMinutes,'AID_VISIT_TIME');
  if(a.id==='conversation')check(conversationDurations.includes(a.end-a.start)&&s.place!==null&&a.practicePercent===100,'INVALID_ENCOUNTER');
  if(a.id==='bicycle.buy')check(s.mobility!=null&&!s.mobility.bicycle&&a.end-a.start===bicycleRules.purchaseMinutes,'INVALID_BICYCLE_PURCHASE');
  if(carAction(a.id)){
   check(a.end-a.start===carDuration(a.id),'INVALID_CAR_ACTIVITY');
   if(a.id==='car.buy')check(!s.mobility.car,'CAR_ALREADY_OWNED');
   else{check(carAvailable(s),'CAR_UNAVAILABLE');quoteCarRefuel(s.mobility.car,a.fuelLitres);}
  }
  if(a.id!=='car.refuel')check(!Object.hasOwn(a,'fuelLitres'),'INVALID_CAR_ACTIVITY');
  if(Object.hasOwn(a,'automaticFuel')){
   check(a.id==='car.refuel'&&a.automaticFuel===true,'INVALID_AUTO_REFUEL');
   const q=quoteAutomaticFuel(s,s.mobility.car,a.end);
   check(q&&a.fuelLitres<=q.litres,'FUEL_BUDGET_LIMIT');
  }
  if(foodAction(s,a.id)){
   check(a.foodParams&&typeof a.foodParams==='object'&&a.end-a.start===foodDuration(a.id,a.foodParams),'MINUTE_FOOD_ACTIVITY');
  }else check(!Object.hasOwn(a,'foodParams'),'MINUTE_FOOD_ACTIVITY');
  check(activityAllowedAtPlace(s,a.id,minuteActivities[a.id]),'WRONG_LOCATION');
  check(a.id==='travel'?validPlace(a.destination)&&a.destination!==s.place:!Object.hasOwn(a,'destination'),'MINUTE_DESTINATION');
  if(s.mobility==null)check(!Object.hasOwn(a,'route')&&!Object.hasOwn(a,'transitFarePaid'),'INVALID_WALK_ROUTE');
  if(Object.hasOwn(a,'automaticTransit')){
   check(a.id==='travel'&&a.route?.mode==='bus'&&a.automaticTransit===true&&s.mobility?.busPolicy?.enabled,'INVALID_AUTO_TRANSIT');
   if(!a.transitFarePaid)check(automaticFareAllowed(s,a.route),'BUS_BUDGET_LIMIT');
   else check(BigInt(busPolicyAt(s,a.route.boardMinute).spentCents)>=BigInt(a.route.fareCents),'BUS_BUDGET_LIMIT');
  }
  if(Object.hasOwn(a,'routineSlot'))check(discrete.has(a.id)&&Number.isSafeInteger(a.routineSlot)&&
   a.routineSlot===Math.floor(a.start/60)&&a.routineSlot!==s.servedSlot&&minutePlannedAt(s.week,a.start)===a.id&&a.end<=60*(a.routineSlot+1),'MINUTE_ROUTINE_ACTIVITY');
 }
 return true;
}
export function validateMinuteGame(s){return validateMinuteGameInternal(s);}
// Internal experimental read-only validator, never accepts a caller's
// replacement validator or scope. The same canonical checks run; only
// proven static immutable agendas and roster/capacity facts may be reused.
// Mutable agendas always take the ordinary path. Public loading is unchanged.
export function createHybridWorldValidator(){
 const scope=createNpcDraftScope({reuseFrozenValidationWeeks:true});
 return state=>validateMinuteGameInternal(state,null,scope);
}
function validateMinuteGameInternal(s,metrics=null,npcDraft=null){
 validateMinuteActor(s);
 if(Object.hasOwn(s,'routineSchedule')){
  const q=s.routineSchedule;
  check(q&&typeof q==='object'&&Object.keys(q).sort().join(',')==='at,createdAt,name,version,week'&&
   q.version===1&&validMinute(q.createdAt)&&q.createdAt<=s.timeline.minute&&
   validMinute(q.at)&&q.at===nextRoutineMonday(q.createdAt)&&
   typeof q.name==='string'&&q.name.length>0&&q.name.length<=80&&q.name.trim()===q.name&&
   validDenseWeek(q.week,minuteDurations),'INVALID_ROUTINE_SCHEDULE');
 }
 validateWorldFoodBank(s);
 if(Object.hasOwn(s,'automaticHydration'))check(typeof s.automaticHydration==='boolean','INVALID_HYDRATION_POLICY');
 if(Object.hasOwn(s,'population')){
  check(s.mobility!=null,'MOBILITY_DISABLED');
  validatePopulation(s.population,s.timeline.minute,metrics||npcDraft?actor=>{
   if(metrics)metrics.npcWorldSliceValidations++;
   return validateMinuteActor(actor,npcDraft,metrics);
  }:validateMinuteActor,npcDraft,metrics,s.monthlyPayroll??null);
  if(neighborhoodEnabled(s.population))check(s.relationships,'RELATIONSHIPS_REQUIRED');
 }
 validateEncounters(s);validateNpcSocial(s);validateWorldRelationships(s);validateInitiative(s,activities,minuteDurations);
 return true;
}
export function loadMinuteGame(raw){const s=JSON.parse(raw);validateMinuteGame(s);return s;}
// The returned state and ledger are atomic: any failure rejects the entire
// command, including elapsed minutes, income and one-time effects.
// Private entry: callers hold a validated world/actor snapshot. Retain
// independent mutable drafts and output validation. Only a private NPC
// scope may reuse a detached, read-only week across internal slices.
function executeMinuteActor(state,command,automaticHydration=state.automaticHydration===true,remote=false,npcDraft=null,metrics=null){
 try{
  check(command&&typeof command.type==='string','COMMAND_INVALID');
  if(metrics){metrics.npcDispatches++;if(!npcDraft)metrics.npcFullDraftClones++;}
  let s=npcDraft?npcDraft(state,command,metrics):structuredClone(state),code='OK';
  const receipts=[];let elapsed=0,paid=0,practice=0,completed=false;
  const payrollAccruals=[],payrollPayments=[];
  function settleMonthly(from,to,paidMinutes,practiceMinutes,hourlyRateCents){
   const p=advanceMonthlyPayroll(s.monthlyPayroll,s.moneyCents,{from,to,paidMinutes,practiceMinutes,hourlyRateCents});
   s.monthlyPayroll=p.state;s.moneyCents=p.liquidCents;receipts.push(...p.cashEntries);
   if(p.accrual)payrollAccruals.push(p.accrual);
   if(p.receipt)payrollPayments.push(p.receipt);
   return {paidMinutes,practiceMinutes};
  }
  const secondaryMinutes={};let secondaryPractice=0,automaticWaterMinutes=0;
  const activityMinutes={},decisions=[],foodMovements=[],travelMeters={walk:0,bike:0,car:0,bus:0},transitMinutes={walk:0,wait:0,ride:0};
  function begin(cmd,routine=false){
    check(!s.event,'EVENT_PENDING');
    check(!s.timeline.activity,'ACTIVITY_BUSY');
    check(knownActivity(s,cmd.id),'UNKNOWN_ACTIVITY');
    const a=actionFor(s,cmd.id),isFood=foodAction(s,cmd.id),params=isFood?foodParams(cmd.id,cmd):null;
    if(cmd.id==='travel'){
     check(actorMayUsePlace(s,cmd.destination),'SCALE_SITE_FORBIDDEN');
     check(s.mobility!=null||cmd.mode===undefined||cmd.mode==='walk','MOBILITY_DISABLED');
    }
    if(cmd.id==='bicycle.buy')check(!s.mobility.bicycle,'BICYCLE_ALREADY_OWNED');
    if(cmd.id==='car.buy')check(!s.mobility.car,'CAR_ALREADY_OWNED');
    if(cmd.id==='car.refuel')check(carAvailable(s),'CAR_UNAVAILABLE');
    const route=s.mobility!=null&&cmd.id==='travel'?quotePhysicalTravel(s,cmd.destination,cmd.mode??'walk'):null;
    if(route)check(route.duration>0,'INVALID_DESTINATION');
    const expected=route?route.duration:cmd.id===aidActivityId?foodBankRules.visitMinutes:isFood?foodDuration(cmd.id,params):cmd.id==='bicycle.buy'?bicycleRules.purchaseMinutes:carAction(cmd.id)?carDuration(cmd.id):minuteDurations[cmd.id];
    const duration=cmd.duration??expected;
    if(cmd.id==='conversation')check(conversationDurations.includes(duration)&&s.place!==null,'INVALID_ENCOUNTER_DURATION');
    check(activityAllowedAtPlace(s,cmd.id,a),'WRONG_LOCATION');
    check(Number.isSafeInteger(duration)&&duration>0&&duration<=MINUTES_PER_WEEK&&
     (!(fixed.has(cmd.id)||isFood||cmd.id===aidActivityId||cmd.id==='bicycle.buy'||carAction(cmd.id))||duration===expected),'INVALID_DURATION');
    if(isFood){
     planMinuteFood(s.food,cmd.id,params,s.timeline.minute,s.place,s.moneyCents);
     quoteMinuteFoodCompletion(s.food,cmd.id,params,s.timeline.minute,s.place,s.moneyCents,s.monthlyPayroll);
    }
    const cost=cmd.id==='car.refuel'?quoteCarRefuel(s.mobility.car,cmd.litres).costCents:a.costCents??'0';
    check(canAfford(s.moneyCents,cost),'INSUFFICIENT_FUNDS');
    if(carAction(cmd.id)){
     const end=addMinutes(s.timeline.minute,duration);
     const midnights=Math.floor((end-1)/1440)-Math.floor(s.timeline.minute/1440);
     check(BigInt(s.moneyCents)-BigInt(midnights)*BigInt(economyRules.dailyHousing)>=BigInt(cost),'INSUFFICIENT_FUNDS');
    }
    const percent=cmd.practicePercent??(eligible(cmd.id)?100:0);
    check(validPercent(percent)&&(eligible(cmd.id)||percent===0),'INVALID_PRACTICE');
    if(cmd.id==='travel')check(validPlace(cmd.destination)&&cmd.destination!==s.place,'INVALID_DESTINATION');
    if(s.npcFood&&cmd.id==='eat'){
     const meal=prepareNpcMeal(s.npcFood,s.moneyCents,s.timeline.minute);
     s.npcFood=meal.state;s.moneyCents=meal.liquidCents;receipts.push(...meal.receipts);
    }
    s.timeline=startActivity(s.timeline,cmd.id,duration);
    s.timeline.activity.practicePercent=percent;
    if(isFood)s.timeline.activity.foodParams=params;
    if(cmd.id==='car.refuel'){
     s.timeline.activity.fuelLitres=cmd.litres;
     if(routine){
      const q=quoteAutomaticFuel(s,s.mobility.car,s.timeline.activity.end);
      check(q&&cmd.litres<=q.litres,'FUEL_BUDGET_LIMIT');
      s.timeline.activity.automaticFuel=true;
     }
    }
    if(cmd.id==='travel'){
     s.timeline.activity.destination=cmd.destination;
     if(route){
      s.timeline.activity.route=route;s.place=null;
      if(route.mode==='bus'){
       s.timeline.activity.transitFarePaid=false;
       if(routine){check(automaticFareAllowed(s,route),'BUS_BUDGET_LIMIT');s.timeline.activity.automaticTransit=true;}
      }
     }
    }
    if(routine&&Object.hasOwn(cmd,'routineSlot'))s.timeline.activity.routineSlot=cmd.routineSlot;
  }
  function cancelCurrent(){
   check(canCancelTravel(s),'BUS_IN_MOTION');
   if(s.mobility!=null&&s.timeline.activity?.id==='travel'){
    const position=currentWalkingPosition(s);
    const mode=s.timeline.activity.route.mode;
    s.mobility={...s.mobility,position,...(mode==='bike'?{bicycle:{position:{...position}}}:mode==='car'?{car:{...s.mobility.car,position:{...position}}}:{})};s.place=position.node??null;
   }
   s.timeline=cancelActivity(s.timeline).timeline;
  }
  function finishTravel(active){
   s.place=active.destination;
   if(s.mobility!=null){
    const position=nodePosition(active.destination);
    s.mobility={...s.mobility,position,...(active.route.mode==='bike'?{bicycle:{position:{...position}}}:active.route.mode==='car'?{car:{...s.mobility.car,position:{...position}}}:{})};
   }
  }
  function advanceActive(until){
    while(s.timeline.minute<until&&s.timeline.activity&&!s.event){
     const primary=s.timeline.activity,a=actionFor(s,primary.id);
     if(metrics)metrics.npcHorizonQueries++;
      const horizon=exactActorHorizon(s,a,until,{automaticHydration,remote});
     if(horizon){
      const {from,to,kind}=horizon,span=to-from,done=to===primary.end;
      const nextFood=s.food!=null?forecastMinuteFood(s.food,from,to):s.food;
      s.needs=advanceMinuteNeeds(s.needs,{id:primary.id,from,to,elapsed:span,completed:done},a);
      if(s.modules.learning)Object.assign(s,advanceIdleLearningMinutes(s,span));
      if(kind==='paid'){
       const offset=from-primary.start,p=primary.practicePercent;
       const actualPractice=Math.floor((offset+span)*p/100)-Math.floor(offset*p/100);
       practice+=actualPractice;
       if(s.monthlyPayroll)settleMonthly(from,to,span,actualPractice,a.incomeCents);
       else{
        // Preserve the legacy per-minute cash receipts and overflow checks.
        for(let i=0;i<span;i++){
         const pay=settlePaidMinutes(s.moneyCents,{elapsedMinutes:1,paidMinutes:1,practiceMinutes:0,
          hourlyRateCents:a.incomeCents,remainder:s.payrollRemainder});
         s.moneyCents=pay.balance;s.payrollRemainder=pay.remainder;receipts.push(...pay.entries);
        }
       }
       paid+=span;
      }else if(s.monthlyPayroll)settleMonthly(from,to,0,0,'0');
      const e=settleMinuteEnd(s.moneyCents,primary.id,a,to,done);
      s.moneyCents=e.balance;receipts.push(...e.entries);
      if(s.food!=null)s.food=nextFood;
      if(kind==='walk'){
       const speed=travelSpeeds.walk;
       travelMeters.walk+=Math.min(primary.route.meters,(to-primary.start)*speed)-Math.min(primary.route.meters,(from-primary.start)*speed);
      }
      s.timeline.minute=to;
      elapsed+=span;activityMinutes[primary.id]=(activityMinutes[primary.id]??0)+span;
      if(done){
       s.timeline.activity=null;completed=true;
       if(kind==='walk')finishTravel(primary);
       if(Object.hasOwn(primary,'routineSlot'))s.servedSlot=primary.routineSlot;
      }
      if(metrics){metrics.npcExactSpans++;metrics.npcExactMinutes+=span;metrics.exactSpansByKind[kind]++;}
      continue;
     }
     if(metrics)metrics.npcMinuteAttempts++;
     // An automatic drink is selected for this minute only. The temporary
     // descriptor is not persisted or counted if the primary cannot advance.
     const autoDrink=automaticHydration&&shouldDrinkDuringActivity(s);
     const active=autoDrink?attachSecondary(s,'water',1):primary;
     if(s.timeline.minute+1===active.end&&!canAfford(s.moneyCents,a.costCents??'0'))return 'INSUFFICIENT_FUNDS';
     const offset=s.timeline.minute-active.start;
     const bus=active.route?.mode==='bus';
     if(bus&&!active.transitFarePaid&&s.timeline.minute===active.route.boardMinute){
      if(active.automaticTransit){
       check(automaticFareAllowed(s,active.route),'BUS_BUDGET_LIMIT');
       s.mobility={...s.mobility,busPolicy:recordAutomaticFare(s,active.route.fareCents,s.timeline.minute)};
      }
      const fare=settleTransitFare(s.moneyCents,active.route.line,active.route.fareCents);
      s.moneyCents=fare.balance;receipts.push(...fare.entries.map(entry=>active.automaticTransit?{...entry,automatic:true,minute:s.timeline.minute}:entry));
      active.transitFarePaid=true;note(s,'Billete de autobús '+active.route.line+': '+active.route.fareCents+' céntimos.');
     }
     // Deterministic effective practice; time and pay are independent.
     const attention=minuteAttention(active,s.timeline.minute),practising=attention.primary;
     const actualSkill=attention.social?'social':practising?(a.skill??null):null;
     // This transaction owns a deep-cloned timeline. The enclosing loop
     // and validated activity bounds guarantee one minute, so no need to
     // copy the entire activity or revalidate its unchanged bounds each tick.
     const from=s.timeline.minute,to=from+1;
     const slice={id:active.id,from,to,elapsed:1,completed:to===active.end};
     let nextFood=s.food,foodResult=null;
     if(s.food!=null){
      nextFood=advanceMinuteFood(s.food,slice.from,slice.to);
      if(slice.completed&&foodAction(s,active.id)){
       try{foodResult=planMinuteFood(nextFood,active.id,active.foodParams,slice.to,s.place,s.moneyCents);}
       catch(e){if(isFoodBlock(e.code))return e.code;throw e;}
       nextFood=foodResult.food;
      }
     }
     // Quality is consumed only by a real skill practice update.
     const quality=s.modules.learning&&actualSkill?learningQuality(readMinuteNeeds(s.needs)):0;
     const secondary=active.secondary,secondaryDone=secondary?.end===slice.to;
     s.needs=advanceMinuteNeeds(s.needs,slice,a,secondaryDone&&secondary.id==='water'?{id:'water',activity:activities.water}:null);
     if(secondary){
      secondaryMinutes[secondary.id]=(secondaryMinutes[secondary.id]??0)+1;
      if(autoDrink)automaticWaterMinutes++;
      if(attention.social)secondaryPractice++;
      if(secondaryDone&&!slice.completed)delete primary.secondary;
     }
     if(s.modules.learning)Object.assign(s,advanceLearningMinute(s,actualSkill,quality));
     const p=s.monthlyPayroll?settleMonthly(from,to,a.incomeCents?1:0,practising?1:0,a.incomeCents??'0'):
      settlePaidMinutes(s.moneyCents,{elapsedMinutes:1,paidMinutes:a.incomeCents?1:0,
       practiceMinutes:practising?1:0,hourlyRateCents:a.incomeCents??'0',remainder:s.payrollRemainder});
     if(!s.monthlyPayroll){s.moneyCents=p.balance;s.payrollRemainder=p.remainder;receipts.push(...p.entries);}
     const e=settleMinuteEnd(s.moneyCents,active.id,foodResult?{...a,costCents:foodResult.costCents}:a,slice.to,slice.completed);
     s.moneyCents=e.balance;
     receipts.push(...e.entries.map(entry=>active.automaticFuel&&entry.reason==='vehicle.fuel'?{...entry,automatic:true}:entry));
     if(s.food!=null)s.food=nextFood;
     if(foodResult)foodMovements.push({id:active.id,minute:slice.to,quantity:foodResult.quantity,costCents:foodResult.costCents});
     if(bus){
      const before=walkingProgress(active.route,offset),after=walkingProgress(active.route,offset+1);
      travelMeters.walk+=after.walkedMeters-before.walkedMeters;
      travelMeters.bus+=after.busMeters-before.busMeters;
      transitMinutes[before.phase==='dwell'?'ride':before.phase]++;
     }else if(active.id==='travel'&&active.route){
      const speed=travelSpeeds[active.route.mode];
      const meters=Math.min(active.route.meters,(offset+1)*speed)-Math.min(active.route.meters,offset*speed);
      travelMeters[active.route.mode]+=meters;
      if(active.route.mode==='car')s.mobility={...s.mobility,car:consumeCarFuel(s.mobility.car,meters)};
     }
     s.timeline.minute=slice.to;if(slice.completed)s.timeline.activity=null;
     elapsed++;paid+=p.paidMinutes;practice+=p.practiceMinutes;
     activityMinutes[active.id]=(activityMinutes[active.id]??0)+1;
     if(slice.completed){
      if(s.npcFood&&active.id==='eat')s.npcFood=consumeNpcMeal(s.npcFood,slice.to);
      completed=true;
      if(active.id==='travel')finishTravel(active);
      if(active.id==='bicycle.buy')s.mobility={...s.mobility,bicycle:{position:nodePosition(s.place)}};
      if(active.id==='car.buy')s.mobility={...s.mobility,car:createCar(nodePosition(s.place))};
      if(active.id==='car.refuel'){
       const q=quoteCarRefuel(s.mobility.car,active.fuelLitres);
       const fuelPolicy=active.automaticFuel?recordAutomaticFuel(s,q.costCents,s.timeline.minute):null;
       s.mobility={...s.mobility,car:q.car,...(fuelPolicy?{fuelPolicy}:{})};
       if(active.automaticFuel)note(s,'Repostaje automático: '+active.fuelLitres+' L.');
      }
      if(Object.hasOwn(active,'routineSlot'))s.servedSlot=active.routineSlot;
     }
     if(s.modules.events&&actualSkill)discoverEvent(s,actualSkill,note);
     if(metrics)metrics.npcMinuteSteps++;
    }
    return s.event?'EVENT_PENDING':s.timeline.activity?'OK':'ACTIVITY_COMPLETE';
  }
  switch(command.type){
   case 'mobility.enable':{
    check(!s.event,'EVENT_PENDING');check(!s.timeline.activity,'ACTIVITY_BUSY');check(s.mobility==null,'MOBILITY_ALREADY_ENABLED');
    s.mobility=createWalkingState(s.place);break;
   }
   case 'transit.configure':{
    check(!s.event,'EVENT_PENDING');check(!s.timeline.activity,'ACTIVITY_BUSY');
    s.mobility={...s.mobility,busPolicy:configureBusPolicy(s,command)};break;
   }
   case 'fuel.configure':{
    check(!s.event,'EVENT_PENDING');check(!s.timeline.activity,'ACTIVITY_BUSY');
    s.mobility={...s.mobility,fuelPolicy:configureFuelPolicy(s,command)};break;
   }
   case 'mobility.configure':{
    check(!s.event,'EVENT_PENDING');check(!s.timeline.activity,'ACTIVITY_BUSY');check(s.mobility!=null,'MOBILITY_DISABLED');
    check(validTransportPreference(command.preference),'INVALID_TRANSPORT_PREFERENCE');
    s.mobility={...s.mobility,preference:command.preference};break;
   }
   case 'travel.redirect':{
    check(!s.event,'EVENT_PENDING');check(s.mobility!=null&&s.timeline.activity?.id==='travel','NO_WALK_IN_PROGRESS');
    const mode=s.timeline.activity.route.mode;
    check(mode!=='bus','BUS_REDIRECT');
    cancelCurrent();begin({id:'travel',destination:command.destination,mode});break;
   }
   case 'food.enable':{
    check(!s.event,'EVENT_PENDING');check(!s.timeline.activity,'ACTIVITY_BUSY');check(s.food==null,'FOOD_ALREADY_ENABLED');
    s.food=createMinuteFood(s.timeline.minute);break;
   }
   case 'food.configure':{
    check(!s.event,'EVENT_PENDING');check(!s.timeline.activity,'ACTIVITY_BUSY');check(s.food!=null,'FOOD_DISABLED');
    s.food=configureMinuteFood(s.food,command,s.timeline.minute);break;
   }
   case 'secondary.start':{
    check(!s.event,'EVENT_PENDING');
    s.timeline.activity=attachSecondary(s,command.id,command.duration??1);break;
   }
   case 'secondary.cancel':{
    check(!s.event,'EVENT_PENDING');check(s.timeline.activity?.secondary,'NO_SECONDARY');
    delete s.timeline.activity.secondary;break;
   }
   case 'activity.start':begin(command);break;
   case 'activity.cancel':
    check(!s.event,'EVENT_PENDING');
    cancelCurrent();break;
   case 'advance':
   case 'routine.advance':{
    check(Number.isSafeInteger(command.minutes)&&command.minutes>0&&command.minutes<=MINUTES_PER_WEEK,'INVALID_DURATION');
    if(s.event){code='EVENT_PENDING';break;}
    const automatic=command.type==='routine.advance';
    if(!automatic)check(s.timeline.activity!==null,'NO_ACTIVE_ACTIVITY');
    const until=addMinutes(s.timeline.minute,command.minutes);
    while(s.timeline.minute<until){
     if(!s.timeline.activity){
      if(!automatic)break;
      if(metrics)metrics.npcAgendaPlans++;
      const decision=planFoodProvision(s,activities,minuteDurations)??planFuelProvision(s,activities,minuteDurations)??planMinuteRoutine(s,activities,minuteDurations,s.food?{canEat:()=>preparedPortionsAt(s.food,s.timeline.minute+minuteDurations.eat)>0}:{});
      if(decision.duration>MAX_MINUTE-s.timeline.minute){code='CLOCK_HORIZON';break;}
      begin(decision,true);
      decisions.push({minute:s.timeline.minute,...decision});
     }
     const outcome=advanceActive(until);
     if(outcome==='EVENT_PENDING'||isFoodBlock(outcome)){code=outcome;break;}
     if(!automatic){code=outcome;break;}
    }
    break;
   }
   case 'routine.set':{
    check(!s.timeline.activity,'ACTIVITY_BUSY');
    check(Number.isInteger(command.day)&&command.day>=0&&command.day<7&&
     Number.isInteger(command.hour)&&command.hour>=0&&command.hour<24&&known(command.id),'INVALID_SLOT');
    const now=clockParts(s.timeline.minute);
    check(!(s.servedSlot===now.legacyHour&&command.day===now.dayIndex&&command.hour===now.hour),'SLOT_ALREADY_SERVED');
    s.week[command.day][command.hour]=command.id;break;
   }
   case 'routine.copyWorkdays':
   case 'routine.restore':{
    check(!s.event,'EVENT_PENDING');
    check(!s.timeline.activity,'ACTIVITY_BUSY');
    const proposed=command.type==='routine.restore'?defaultWeek():structuredClone(s.week);
    if(command.type==='routine.copyWorkdays'){
     check(Number.isInteger(command.day)&&command.day>=0&&command.day<7,'INVALID_DAY');
     const template=[...s.week[command.day]];
     for(let i=0;i<5;i++)proposed[i]=[...template];
    }
    const now=clockParts(s.timeline.minute);
    check(s.servedSlot!==now.legacyHour||proposed[now.dayIndex][now.hour]===s.week[now.dayIndex][now.hour],'SLOT_ALREADY_SERVED');
    s.week=proposed;break;
   }
   case 'event.resolve':
    check(s.event!==null,'NO_EVENT');check(typeof command.accept==='boolean','INVALID_DECISION');
    check(!command.accept||canAfford(s.moneyCents,economyRules.opportunityCost),'INSUFFICIENT_FUNDS');
    if(command.accept)receipts.push({reason:'event.investment',target:s.event,deltaCents:'-'+economyRules.opportunityCost,
     beforeCents:s.moneyCents,afterCents:(BigInt(s.moneyCents)-BigInt(economyRules.opportunityCost)).toString()});
    s=resolveEvent(s,command.accept,note);break;
   default:throw Object.assign(new Error('UNKNOWN_COMMAND'),{code:'UNKNOWN_COMMAND'});
  }
  if(metrics)metrics.npcOutputValidations++;
  validateMinuteActor(s,npcDraft,metrics);
  check(s.timeline.minute-state.timeline.minute===elapsed,'TIME_CONSERVATION');
  check(receipts.reduce((n,x)=>n+BigInt(x.deltaCents),0n)===BigInt(s.moneyCents)-BigInt(state.moneyCents),'MONEY_CONSERVATION');
  if(s.npcFood)check(BigInt(s.npcFood.totalSpentCents)-BigInt(state.npcFood.totalSpentCents)===
   receipts.filter(r=>r.reason==='npc.food.purchase').reduce((n,r)=>n-BigInt(r.deltaCents),0n),'NPC_FOOD_MONEY_CONSERVATION');
  if(s.monthlyPayroll){
   const accrued=payrollAccruals.reduce((n,r)=>n+BigInt(r.amountCents),0n);
   const settled=payrollPayments.reduce((n,r)=>n+BigInt(r.amountCents),0n);
   check(BigInt(s.monthlyPayroll.pendingCents)-BigInt(state.monthlyPayroll.pendingCents)===accrued-settled&&
    receipts.filter(r=>r.reason==='payroll.payment').reduce((n,r)=>n+BigInt(r.deltaCents),0n)===settled&&
    payrollAccruals.reduce((n,r)=>n+r.paidMinutes,0)===paid,'PAYROLL_CONSERVATION');
  }
  check(Object.values(activityMinutes).reduce((a,b)=>a+b,0)===elapsed,'ACTIVITY_TIME_CONSERVATION');
  check((s.mobility?.car?.usedMicrolitres??0)-(state.mobility?.car?.usedMicrolitres??0)===travelMeters.car*carRules.consumptionPerMeter,'CAR_DISTANCE_CONSERVATION');
  const fuelDebits=receipts.filter(e=>e.reason==='vehicle.fuel').reduce((n,e)=>n-BigInt(e.deltaCents),0n);
  const purchased=BigInt(s.mobility?.car?.purchasedMicrolitres??0)-BigInt(state.mobility?.car?.purchasedMicrolitres??0);
  check(fuelDebits*1000000n===purchased*BigInt(carRules.priceCentsPerLitre),'FUEL_PURCHASE_CONSERVATION');
  check(Object.values(transitMinutes).reduce((n,m)=>n+m,0)<=(activityMinutes.travel??0),'TRANSIT_TIME_CONSERVATION');
  check(automaticWaterMinutes<=(secondaryMinutes.water??0),'HYDRATION_CONSERVATION');
  check(Object.values(secondaryMinutes).reduce((a,b)=>a+b,0)<=elapsed&&practice+secondaryPractice<=elapsed,'ATTENTION_CONSERVATION');
  return {ok:true,code,state:s,elapsed,paid,practice,completed,receipts,activityMinutes,decisions,foodMovements,travelMeters,transitMinutes,...(s.monthlyPayroll?{payrollAccruals,payrollPayments}:{}),...(Object.keys(secondaryMinutes).length?{secondaryMinutes,secondaryPractice}:{}),...(automaticWaterMinutes?{automaticWaterMinutes}:{})};
 }catch(e){return failure(state,e);}
}

// Internal H4b laboratory only. Public commands still cannot start a
// conversation without the world encounter API. These helpers require
// both actual participant drafts; caller owns cooldowns and the shared
// reservation, and must publish both actors and history atomically.
function validateLabPair(session,pair){
 const ids=session?.participants,duration=session?.end-session?.start;
 check(Array.isArray(ids)&&ids.length===2&&ids[0]!==ids[1]&&ids.every(id=>id!=='p'&&npcIdentity(id))&&
  [npcSocialRules.minimumDuration,npcSocialRules.preferredDuration].includes(duration)&&
  Number.isSafeInteger(session.start)&&session.start>=0&&session.start%npcSocialRules.interval===0&&
  session.end<=MAX_MINUTE&&session.place!==null&&districtPlace(session.place)&&Array.isArray(pair)&&pair.length===2,
  'INVALID_HYBRID_SOCIAL_PAIR');
 if(isResidentialPlace(session.place)){
  const homes=ids.map(id=>npcIdentity(id).home);
  check(homes[0]===homes[1]&&residenceForUnit(homes[0])?.place===session.place,'INVALID_HYBRID_SOCIAL_LOCATION');
 }
 for(const a of pair){
  validateMinuteActor(a);
  check(!a.population&&!a.encounters&&!a.npcSocial&&a.place===session.place,'INVALID_HYBRID_SOCIAL_LOCATION');
 }
 return duration;
}
// Internal experimental registry dispatch. The caller owns the actor graph
// and keeps its draft scope private. Full standalone ingress validation is
// unchanged; only the private draft and its output week validation may be
// reused. No player, public world, or public command takes this path.
export function advanceHybridOwnedActor(actor,minutes,scope,stats){
 try{
  validateMinuteGame(actor);
  check(!Object.hasOwn(actor,'population')&&!Object.hasOwn(actor,'initiative')&&
   !Object.hasOwn(actor,'encounters')&&!Object.hasOwn(actor,'npcSocial')&&
   !Object.hasOwn(actor,'relationships'),'INVALID_HYBRID_OWNED_ACTOR');
  const draft=(state,command)=>scope(state,command,stats);
  draft.validateWeek=(week,validate)=>scope.validateWeek(week,validate,stats);
  return executeMinuteActor(actor,{type:'routine.advance',minutes},actor.automaticHydration===true,false,draft);
 }catch(e){return failure(actor,e);}
}
export function prepareHybridNpcPair(session,pair){
 const duration=validateLabPair(session,pair);
 for(const a of pair)check(a.timeline.minute===session.start&&
  autonomousLeisureWindow(a,activities,minuteDurations)>=duration,'HYBRID_SOCIAL_CONSENT_REQUIRED');
 return pair.map(a=>prepareNpcEncounterActor(a,session,executeMinuteActor));
}
export function advanceHybridNpcPair(session,pair,until){
 validateLabPair(session,pair);
 const from=pair[0].timeline.minute;
 check(validMinute(until)&&from>=session.start&&from<session.end&&until>from&&
  until<=session.start+npcSocialRules.interval,'INVALID_HYBRID_SOCIAL_WINDOW');
 for(const a of pair){
  const talk=a.timeline.activity;
  check(a.timeline.minute===from&&talk?.id==='conversation'&&talk.start===session.start&&talk.end===session.end&&
   !talk.secondary,'INVALID_HYBRID_SOCIAL_RESERVATION');
 }
 return pair.map(a=>{
  const r=executeMinuteActor(a,{type:'routine.advance',minutes:until-from});
  check(r.ok,'HYBRID_SOCIAL_ADVANCE_FAILED:'+r.code);
  check(r.elapsed===until-from&&r.state.timeline.minute===until&&
   r.activityMinutes.conversation===Math.min(session.end,until)-from,'HYBRID_SOCIAL_TIME_CONSERVATION');
  return r;
 });
}

// I2a: internal dispatch of an already authorized player partner.
// The registry owns the reservation and checks the player's same prefix;
// no standalone command can create an unmatched conversation.
export function advanceHybridPlayerPartner(session,actor,until){
 validateMinuteActor(actor);
 const from=actor.timeline.minute,secondary=session?.mode==='secondary';
 const talk=secondary?actor.timeline.activity?.secondary:actor.timeline.activity;
 check(session&&npcIdentity(session.npcId)&&session.npcId!=='p'&&
  conversationDurations.includes(session.end-session.start)&&from>=session.start&&from<session.end&&
  validMinute(until)&&until>from&&until-from<=npcSocialRules.interval&&actor.place===session.place&&
  talk?.id==='conversation'&&talk.start===session.start&&talk.end===session.end,'INVALID_HYBRID_PLAYER_RESERVATION');
 const r=executeMinuteActor(actor,{type:'routine.advance',minutes:until-from});
 check(r.ok,'HYBRID_PLAYER_PARTNER_ADVANCE_FAILED:'+r.code);
 const shared=secondary?r.secondaryMinutes:r.activityMinutes;
 check(r.elapsed===until-from&&r.state.timeline.minute===until&&shared?.conversation===Math.min(until,session.end)-from,
  'HYBRID_PLAYER_TIME_CONSERVATION');
 return r;
}

// I2b: execute ONLY Alex's actual prefix. The experimental owning
// transaction validates the shared world and publishes it with all NPCs.
// No canonical NPC dispatch, caller-provided oracle result or second clock.
export function advanceHybridPlayerPrefix(actor,command,session=null){
 validateMinuteActor(actor);
 check(!['population','npcSocial','relationships','encounters','initiative'].some(k=>Object.hasOwn(actor,k))&&
  ['advance','routine.advance'].includes(command?.type),'INVALID_HYBRID_PLAYER_PREFIX');
 const a=actor.timeline.activity,secondary=session?.mode==='secondary';
 const talking=a?.id==='conversation'||a?.secondary?.id==='conversation';
 check(talking===!!session,'INVALID_HYBRID_PLAYER_RESERVATION');
 if(session){
  const talk=secondary?a?.secondary:a,minute=actor.timeline.minute;
  check(npcIdentity(session.npcId)&&session.npcId!=='p'&&actor.place===session.place&&
   conversationDurations.includes(session.end-session.start)&&session.start<=minute&&minute<session.end&&
   talk?.id==='conversation'&&talk.start===session.start&&talk.end===session.end,'INVALID_HYBRID_PLAYER_RESERVATION');
 }
 return executeMinuteActor(actor,command);
}

function emptyResult(state){
 return {ok:true,code:'OK',state,elapsed:0,paid:0,practice:0,completed:false,receipts:[],
  activityMinutes:{},decisions:[],foodMovements:[],travelMeters:{walk:0,bike:0,car:0,bus:0},transitMinutes:{walk:0,wait:0,ride:0}};
}
function failure(state,e){return {...emptyResult(state),ok:false,code:e.code??'MINUTE_COMMAND_ERROR',error:e.message};}
// The world transaction advances every enabled actor to Alex's actual
// committed time, not the requested jump. Actors never advance while paused.
// Their independent receipts are deliberately not mixed with Alex's wallet.
// executeMinuteCommand validates external input, and every committed
// world slice/reservation below validates its output before reuse.
function executeMinuteWorld(state,command,npcDraft=null,metrics=null){
 try{
  // New residents inherit the experimental policy at their real creation
  // minute, never from Alex's earlier activation date.
  const createResident=options=>{
   let actor=createMinuteGame(options);
   if(state.monthlyPayroll)actor=activateMonthly(actor,options.minute,state.monthlyPayroll.payDay);
   if(state.population?.actors.m.npcFood)actor.npcFood=createNpcFood(options.minute);
   return actor;
  };
  if(command?.type==='neighborhood.expandScale'){
   check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');
   check(!state.event,'EVENT_PENDING');check(!state.timeline.activity,'ACTIVITY_BUSY');
   const next={...structuredClone(state),population:expandScalePopulation(state.population,state.timeline.minute,createResident,command.target),...(state.npcSocial?{npcSocial:upgradeNpcSocial(state.npcSocial)}:{})};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='neighborhood.expandUrban'){
   check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');
   check(!state.event,'EVENT_PENDING');check(!state.timeline.activity,'ACTIVITY_BUSY');
   const next={...structuredClone(state),population:expandUrbanPopulation(state.population,state.timeline.minute,createResident),...(state.npcSocial?{npcSocial:upgradeNpcSocial(state.npcSocial)}:{})};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='neighborhood.expandCity'){
   check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');
   check(!state.event,'EVENT_PENDING');check(!state.timeline.activity,'ACTIVITY_BUSY');
   const next={...structuredClone(state),population:expandCityPopulation(state.population,state.timeline.minute,createResident),...(state.npcSocial?{npcSocial:upgradeNpcSocial(state.npcSocial)}:{})};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='studentEmployment.enable'){
   check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');
   check(!state.event,'EVENT_PENDING');check(!state.timeline.activity,'ACTIVITY_BUSY');
   const next={...structuredClone(state),population:enableStudentEmployment(state.population,state.timeline.minute)};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='neighborhood.expandDistrict'){
   check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');check(!state.event,'EVENT_PENDING');
   check(!state.timeline.activity,'ACTIVITY_BUSY');
   const next={...structuredClone(state),population:expandDistrictPopulation(state.population,state.timeline.minute,createResident),...(state.npcSocial?{npcSocial:upgradeNpcSocial(state.npcSocial)}:{})};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='neighborhood.generate'){
   check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');check(!state.event,'EVENT_PENDING');
   check(!state.timeline.activity,'ACTIVITY_BUSY');
   const next={...structuredClone(state),population:expandGeneratedNeighborhood(state.population,state.timeline.minute,createResident),...(state.npcSocial?{npcSocial:upgradeNpcSocial(state.npcSocial)}:{})};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='neighborhood.enable'){
   check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');check(!state.event,'EVENT_PENDING');
   check(!state.timeline.activity,'ACTIVITY_BUSY');
   const next={...structuredClone(state),population:expandPopulation(state.population,state.timeline.minute,createResident),...(state.npcSocial?{npcSocial:upgradeNpcSocial(state.npcSocial)}:{})};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='npcSocial.configure'){
   const next={...structuredClone(state),npcSocial:configureNpcSocial(state,command.enabled)};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='hydration.configure'){
   check(!state.event,'EVENT_PENDING');check(typeof command.enabled==='boolean','INVALID_HYDRATION_POLICY');
   const next={...structuredClone(state),automaticHydration:command.enabled};
   validateMinuteGame(next);return {...emptyResult(next),...(state.population?{npcReports:{}}:{})};
  }
  if(command?.type==='population.enable'){
   check(state.mobility!=null,'MOBILITY_DISABLED');
   check(!state.event,'EVENT_PENDING');check(!state.timeline.activity,'ACTIVITY_BUSY');
   check(!Object.hasOwn(state,'population'),'POPULATION_ALREADY_ENABLED');
   const next={...structuredClone(state),population:createPopulation(state.timeline.minute,createResident),relationships:createWorldRelationships(state.timeline.minute)};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='relationships.enable'){
   check(state.population,'POPULATION_DISABLED');check(!state.event,'EVENT_PENDING');check(!state.timeline.activity,'ACTIVITY_BUSY');
   check(!Object.hasOwn(state,'relationships'),'RELATIONSHIPS_ALREADY_ENABLED');
   const next={...structuredClone(state),relationships:createWorldRelationships(state.timeline.minute)};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  // Conversation is a world-only action. A direct actor command must
  // never create one without a willing, co-located second participant.
  check(!(['activity.start','secondary.start'].includes(command?.type)&&command.id==='conversation'),'ENCOUNTER_REQUIRED');
  if(command?.type==='encounter.start'){
   check(command.mode===undefined||command.mode==='secondary','INVALID_ENCOUNTER_MODE');
   const secondary=command.mode==='secondary';
   const session=secondary?quoteSecondaryEncounter(state,command.npcId,command.duration):quoteEncounter(state,command.npcId,command.duration,activities,minuteDurations);
   const {population,encounters,relationships,npcSocial,...player}=state;
   const prepare=actor=>{
    let next=actor;
    if(secondary){
     const result=executeMinuteActor(next,{type:'secondary.start',id:'conversation',duration:command.duration});
     check(result.ok,result.code);return result.state;
    }
    if(next.timeline.activity){
     const cancel=executeMinuteActor(next,{type:'activity.cancel'});
     check(cancel.ok,cancel.code);next=cancel.state;
    }
    const start=executeMinuteActor(next,{type:'activity.start',id:'conversation',duration:command.duration});
    check(start.ok,start.code);return start.state;
   };
   const npc=prepare(npcActor(state,session.npcId)),alex=prepare(player);
   const next={...alex,population:replaceNpcActor(population,session.npcId,npc),encounters:openEncounter(state,session),...(relationships?{relationships}:{}),...(npcSocial?{npcSocial}:{})};
   validateMinuteGame(next);
   return {...emptyResult(next),npcReports:{},encounterCompleted:null};
  }
  if(command?.type==='encounter.cancel'||(command?.type==='activity.cancel'&&state.encounters?.active)||
   (command?.type==='secondary.cancel'&&state.encounters?.active?.mode==='secondary')){
   const active=state.encounters?.active;check(active,'NO_ENCOUNTER');
   const {population,encounters,relationships,npcSocial,...player}=state;
   const secondary=active.mode==='secondary';
   const alex=executeMinuteActor(player,{type:secondary&&command.type!=='activity.cancel'?'secondary.cancel':'activity.cancel'}),
    npc=executeMinuteActor(npcActor(state,active.npcId),{type:secondary?'secondary.cancel':'activity.cancel'});
   check(alex.ok,alex.code);check(npc.ok,npc.code);
   const next={...alex.state,population:replaceNpcActor(population,active.npcId,npc.state),
    encounters:closeEncounter(encounters,state.timeline.minute),...(relationships?{relationships:applyWorldContact(relationships,active,state.timeline.minute)}:{}),...(npcSocial?{npcSocial}:{})};
   validateMinuteGame(next);
   return {...emptyResult(next),npcReports:{},encounterCompleted:{npcId:active.npcId,minutes:state.timeline.minute-active.start,minute:state.timeline.minute,cancelled:true}};
  }
  if(!Object.hasOwn(state,'population')){
   const {foodBank,...actor}=state;
   const r=executeMinuteActor(foodBank?actor:state,command);
   return r.ok?settleFoodBankBoundary(state,r):{...r,state};
  }
  const {population,encounters,relationships,npcSocial,foodBank,...actor}=state;
  const draft=executeMinuteActor(actor,command);
  if(!draft.ok)return {...draft,state};
  const r=draft;
  const advanced=stagePopulationBoundary(state,r,executeMinuteActor,npcDraft,metrics);
  const next={...r.state,population:advanced.population,...(relationships?{relationships}:{}),...(npcSocial?{npcSocial}:{})};
  let encounterCompleted=null;
  if(encounters){
   const active=encounters.active;
   next.encounters=encounters;
   if(active&&r.state.timeline.minute>=active.end){
    next.encounters=closeEncounter(encounters,active.end);
    if(relationships)next.relationships=applyWorldContact(relationships,active,active.end);
    encounterCompleted={npcId:active.npcId,minutes:active.end-active.start,minute:active.end,cancelled:false};
   }
   if(active&&r.elapsed){
    const shared=Math.min(active.end,r.state.timeline.minute)-state.timeline.minute;
    const playerMinutes=active.mode==='secondary'?r.secondaryMinutes:r.activityMinutes;
    const npcMinutes=active.mode==='secondary'?advanced.reports[active.npcId].secondaryMinutes:advanced.reports[active.npcId].activityMinutes;
    check(playerMinutes?.conversation===shared&&npcMinutes?.conversation===shared,'ENCOUNTER_TIME_CONSERVATION');
   }
  }
  const npcEncountersCompleted=[];
  if(r.elapsed)for(const npcActive of npcSocialSessions(npcSocial).sort((a,b)=>a.end-b.end)){
   const shared=Math.min(npcActive.end,r.state.timeline.minute)-state.timeline.minute;
   for(const id of npcActive.participants)check(advanced.reports[id].activityMinutes.conversation===shared,'NPC_ENCOUNTER_TIME_CONSERVATION');
   if(r.state.timeline.minute>=npcActive.end){
    next.npcSocial=completeNpcEncounter(next.npcSocial,npcActive);
    next.relationships=applyNpcContact(next.relationships,npcActive);
    npcEncountersCompleted.push({...npcActive,minutes:npcActive.end-npcActive.start});
   }
  }
  const settled=settleFoodBankBoundary(state,{...r,state:next,npcReports:advanced.reports});
  validateMinuteGameInternal(settled.state,metrics,npcDraft);
  return {...settled,...(encounters?{encounterCompleted}:{}),...(npcEncountersCompleted.length?{npcEncountersCompleted}:{})};
 }catch(e){return failure(state,e);}
}

// Combine committed slices without losing receipts, practice or exact time.
// World-level consent is evaluated at fixed boundaries, never at the
// arbitrary end of a render frame or requested jump.
function mergeAdvance(total,r){
 total.state=r.state;total.code=r.code;
 for(const k of ['elapsed','paid','practice'])total[k]+=r[k];
 total.completed=total.completed||r.completed;
 for(const k of ['receipts','decisions','foodMovements'])total[k].push(...r[k]);
 for(const k of ['payrollAccruals','payrollPayments','aidReceipts'])if(r[k])(total[k]??=[]).push(...r[k]);
 for(const k of ['activityMinutes','travelMeters','transitMinutes']){
  for(const [id,n] of Object.entries(r[k]))total[k][id]=(total[k][id]??0)+n;
 }
 for(const [id,part] of Object.entries(r.npcReports??{})){
  const p=total.npcReports[id]??={elapsed:0,paid:0,practice:0,walkedMeters:0,receipts:[],decisions:[],activityMinutes:{}};
  for(const k of ['elapsed','paid','practice','walkedMeters'])p[k]+=part[k];
  p.receipts.push(...part.receipts);p.decisions.push(...part.decisions);
  for(const k of ['payrollAccruals','payrollPayments'])if(part[k])(p[k]??=[]).push(...part[k]);
  for(const [activity,n] of Object.entries(part.activityMinutes))p.activityMinutes[activity]=(p.activityMinutes[activity]??0)+n;
 }
 if(r.automaticWaterMinutes)total.automaticWaterMinutes=(total.automaticWaterMinutes??0)+r.automaticWaterMinutes;
 if(r.secondaryMinutes){
  total.secondaryMinutes??={};total.secondaryPractice=(total.secondaryPractice??0)+r.secondaryPractice;
  for(const [id,n] of Object.entries(r.secondaryMinutes))total.secondaryMinutes[id]=(total.secondaryMinutes[id]??0)+n;
 }
 for(const [id,part] of Object.entries(r.npcReports??{}))if(part.secondaryMinutes){
  const p=total.npcReports[id];if(part.automaticWaterMinutes)p.automaticWaterMinutes=(p.automaticWaterMinutes??0)+part.automaticWaterMinutes;
  p.secondaryMinutes??={};p.secondaryPractice=(p.secondaryPractice??0)+part.secondaryPractice;
  for(const [activity,n] of Object.entries(part.secondaryMinutes))p.secondaryMinutes[activity]=(p.secondaryMinutes[activity]??0)+n;
 }
 if(r.encounterCompleted)total.encounterCompleted=r.encounterCompleted;
 if(r.npcEncountersCompleted)(total.npcEncountersCompleted??=[]).push(...r.npcEncountersCompleted);
}
// Experimental owning registry uses the same canonical report combiner,
// without importing NPC reports from a second engine or an oracle.
export function emptyHybridAdvanceReport(state){return emptyResult(state);}
export function mergeHybridAdvanceReport(total,part){
 check(part?.ok===true&&!part.npcReports,'INVALID_HYBRID_ADVANCE_REPORT');
 const next=total??emptyResult(part.state);
 mergeAdvance(next,part);
 if(!Object.hasOwn(part,'state'))delete next.state;
 return next;
}
// Opt-in transaction-local counters for NPC advancement, never saved state.
export function measureNpcExecution(state,command){
 const metrics={worldSlices:0,detailPlans:0,npcDispatches:0,npcFullDraftClones:0,npcDetachedWeekDraftClones:0,npcGuardedDraftClones:0,npcGuardedDraftFallbacks:0,
  npcOutputValidations:0,npcWorldSliceValidations:0,npcDenseWeekChecks:0,npcDenseWeekCacheHits:0,npcStudentWeekChecks:0,npcStudentWeekCacheHits:0,npcWorkCapacityChecks:0,npcWorkCapacityCacheHits:0,npcRosterChecks:0,npcRosterCacheHits:0,npcHorizonQueries:0,npcExactSpans:0,npcExactMinutes:0,
  npcMinuteAttempts:0,npcMinuteSteps:0,npcAgendaPlans:0,exactSpansByKind:{idle:0,walk:0,hygiene:0,paid:0}};
 const result=executeMinuteCommandInternal(state,command,metrics);
 return {result,metrics};
}
export function executeMinuteCommand(state,command){return executeMinuteCommandInternal(state,command);}
const sameRoutineWeek=(a,b)=>a.every((day,d)=>day.every((id,h)=>id===b[d][h]));
const routineEditCommands=new Set(['routine.set','routine.copyWorkdays','routine.restore','routine.applyWeek']);
function checkRoutinePreview(state,command){
 check(validDenseWeek(command.week,minuteDurations)&&validDenseWeek(command.expectedWeek,minuteDurations),'INVALID_WEEK');
 check(command.expectedMinute===state.timeline.minute&&command.expectedServedSlot===state.servedSlot&&
  sameRoutineWeek(state.week,command.expectedWeek),'ROUTINE_PREVIEW_STALE');
}
// Shared pure boundary rule for the canonical and owned hybrid clocks.
export function readyScheduledRoutine(state){
 const q=state.routineSchedule;
 if(!q||state.timeline.minute<q.at||state.timeline.activity||state.event||state.initiative?.pending)return state;
 const now=clockParts(state.timeline.minute);
 if(state.servedSlot===now.legacyHour&&state.week[now.dayIndex][now.hour]!==q.week[now.dayIndex][now.hour])return state;
 const {routineSchedule,...world}=state;
 return {...world,week:routineSchedule.week.map(day=>[...day])};
}
// Choose the same scheduled prefix in both owners. The hybrid caller also
// limits end to its next absolute social boundary. No clock is advanced here.
export function scheduledRoutinePrefix(state,end,requestedType){
 const from=state.timeline.minute,q=state.routineSchedule,a=state.timeline.activity;
 let stop=end,type=requestedType;
 if(q){
  if(from<q.at)stop=Math.min(stop,q.at);
  else if(a){
   // Complete the current activity without planning another old one.
   stop=Math.min(stop,a.end);type='advance';
  }else if(!state.event&&!state.initiative?.pending){
   // A served discrete slot cannot be changed within the same hour.
   stop=Math.min(stop,(clockParts(from).legacyHour+1)*60);
  }
 }
 check(stop>from,'INVALID_ROUTINE_SCHEDULE_BOUNDARY');
 return {stop,type};
}
// A protected prefix may use manual advance internally. Its normal
// completion must not leak a different public code merely because an
// automatic request was split at a weekly or social boundary.
export function scheduledRoutineCompletionCode(requestedType,code){
 return requestedType==='routine.advance'&&code==='ACTIVITY_COMPLETE'?'OK':code;
}
// Split only worlds with an explicitly scheduled change. Each old/new prefix
// is executed by the existing canonical world transaction. The schedule is
// world-owned and never passed into an actor, NPC or hybrid registry draft.
function executeScheduledRoutine(state,command,metrics){
 const advancing=['advance','routine.advance'].includes(command?.type);
 function part(world,cmd){
  const {routineSchedule,...plain}=world;
  const r=executeMinuteCommandInternal(plain,cmd,metrics);
  if(!r.ok)return r;
  const next=readyScheduledRoutine({...r.state,...(routineSchedule?{routineSchedule}: {})});
  validateMinuteGame(next);
  return {...r,state:next};
 }
 function rollback(r){return failure(state,{code:r.code,message:r.error});}
 const detached={...state,routineSchedule:structuredClone(state.routineSchedule)};
 if(!advancing){
  const r=part(readyScheduledRoutine(detached),command);
  return r.ok?r:rollback(r);
 }
 check(Number.isSafeInteger(command.minutes)&&command.minutes>0&&command.minutes<=MINUTES_PER_WEEK,'INVALID_DURATION');
 const end=addMinutes(state.timeline.minute,command.minutes);
 let current=readyScheduledRoutine(detached),total=null;
 while(current.timeline.minute<end){
  const from=current.timeline.minute,a=current.timeline.activity;
  const {stop,type}=scheduledRoutinePrefix(current,end,command.type);
  const r=part(current,{...command,type,minutes:stop-from});
  if(!r.ok)return rollback(r);
  if(total)mergeAdvance(total,r);else total=r;
  current=r.state;
  if(r.code==='EVENT_PENDING'||r.code==='INVITATION_PENDING'||isFoodBlock(r.code)||r.code==='CLOCK_HORIZON'||
     !r.elapsed||r.elapsed<stop-from||a?.id===aidActivityId&&current.timeline.minute>=a.end||
     command.type==='advance'&&!current.timeline.activity)break;
 }
 validateMinuteGame(current);
 check(total&&total.elapsed===current.timeline.minute-state.timeline.minute,'TIME_CONSERVATION');
 check(total.receipts.reduce((n,r)=>n+BigInt(r.deltaCents),0n)===BigInt(current.moneyCents)-BigInt(state.moneyCents),'MONEY_CONSERVATION');
 check(Object.values(total.activityMinutes).reduce((n,v)=>n+v,0)===total.elapsed,'ACTIVITY_TIME_CONSERVATION');
 for(const p of Object.values(total.npcReports??{}))check(p.elapsed===total.elapsed,'NPC_TIME_CONSERVATION');
 return {...total,state:current,code:scheduledRoutineCompletionCode(command.type,total.code)};
}
function executeMinuteCommandInternal(state,command,metrics=null){
 try{
  validateMinuteGame(state);
  if(command?.type==='routine.scheduleWeek'){
   check(!state.routineSchedule,'ROUTINE_SCHEDULE_EXISTS');
   check(!state.event,'EVENT_PENDING');check(!state.initiative?.pending,'INVITATION_PENDING');
   checkRoutinePreview(state,command);
   const name=command.name,at=nextRoutineMonday(state.timeline.minute);
   check(typeof name==='string'&&name.length>0&&name.length<=80&&name.trim()===name,'INVALID_ROUTINE_SCHEDULE');
   check(at!==null,'CLOCK_HORIZON');
   const next=structuredClone(state);
   next.routineSchedule={version:1,createdAt:state.timeline.minute,at,name,week:command.week.map(day=>[...day])};
   validateMinuteGame(next);return {...emptyResult(next),...(state.population?{npcReports:{}}:{})};
  }
  if(command?.type==='routine.cancelScheduledWeek'){
   check(state.routineSchedule,'NO_ROUTINE_SCHEDULE');
   const q=state.routineSchedule;
   check(command.expectedAt===q.at&&command.expectedCreatedAt===q.createdAt&&command.expectedName===q.name&&
    validDenseWeek(command.expectedWeek,minuteDurations)&&sameRoutineWeek(command.expectedWeek,q.week),'ROUTINE_PREVIEW_STALE');
   const next=structuredClone(state);delete next.routineSchedule;
   validateMinuteGame(next);return {...emptyResult(next),...(state.population?{npcReports:{}}:{})};
  }
  if(state.routineSchedule){
   check(!routineEditCommands.has(command?.type),'ROUTINE_SCHEDULE_EXISTS');
   return executeScheduledRoutine(state,command,metrics);
  }
  if(command?.type==='npcFood.enable'){
   check(state.population,'POPULATION_REQUIRED');
   check(!state.event&&!state.initiative?.pending,'NPC_FOOD_DECISION_PENDING');
   check(!state.timeline.activity,'ACTIVITY_BUSY');
   check(!state.population.actors.m.npcFood,'NPC_FOOD_ALREADY_ENABLED');
   check(Object.values(state.population.actors).every(n=>n.activity?.id!=='eat'),'NPC_FOOD_MEAL_ACTIVE');
   const next=structuredClone(state);
   for(const record of Object.values(next.population.actors))record.npcFood=createNpcFood(next.timeline.minute);
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  if(command?.type==='foodBank.enable'){
   const r=enableWorldFoodBank(state);validateMinuteGame(r.state);
   return {...emptyResult(r.state),aidReceipts:r.aidReceipts,...(state.population?{npcReports:{}}:{})};
  }
  // The only public entry for an aid visit is the world authorization.
  check(!(command?.type==='activity.start'&&command.id===aidActivityId),'AID_AUTHORIZATION_REQUIRED');
  if(command?.type==='foodBank.collect')command=authorizeFoodBankVisit(state);
  if(state.timeline.activity?.id===aidActivityId&&['advance','routine.advance'].includes(command?.type)){
   check(Number.isSafeInteger(command.minutes)&&command.minutes>0&&command.minutes<=MINUTES_PER_WEEK,'INVALID_DURATION');
   command={...command,minutes:Math.min(command.minutes,state.timeline.activity.end-state.timeline.minute)};
  }
  // Explicit whole-week replacement is a zero-time world transaction.
  // The confirmed preview must still describe the current calendar.
  if(command?.type==='routine.applyWeek'){
   check(!state.event,'EVENT_PENDING');check(!state.initiative?.pending,'INVITATION_PENDING');
   check(!state.timeline.activity,'ACTIVITY_BUSY');
   checkRoutinePreview(state,command);
   const now=clockParts(state.timeline.minute);
   check(state.servedSlot!==now.legacyHour||command.week[now.dayIndex][now.hour]===state.week[now.dayIndex][now.hour],'SLOT_ALREADY_SERVED');
   const next=structuredClone(state);next.week=command.week.map(day=>[...day]);
   validateMinuteGame(next);
   return {...emptyResult(next),...(state.population?{npcReports:{}}:{})};
  }
  if(command?.type==='payroll.monthly.enable'){
   check(!state.event,'EVENT_PENDING');check(!state.initiative?.pending,'INVITATION_PENDING');
   check(!state.timeline.activity,'ACTIVITY_BUSY');
   const minute=state.timeline.minute,next=activateMonthly(structuredClone(state),minute,command.payDay===undefined?1:command.payDay);
   if(next.population)for(const record of Object.values(next.population.actors))activateMonthly(record,minute,next.monthlyPayroll.payDay);
   validateMinuteGame(next);return {...emptyResult(next),...(next.population?{npcReports:{}}:{})};
  }
  if(command?.type==='initiative.configure'){
   const next={...structuredClone(state),initiative:configureInitiative(state,command.enabled,command.duringActivities)};
   validateMinuteGame(next);return {...emptyResult(next),npcReports:{}};
  }
  const policy=state.initiative;
  if(command?.type==='initiative.respond'){
   check(policy?.pending,'NO_INVITATION');check(typeof command.accept==='boolean','INVALID_DECISION');
   const {initiative,...worldState}=state,offer=policy.pending;
   const answered={...policy,pending:null};
   if(!command.accept){
    const next={...structuredClone(worldState),initiative:answered};validateMinuteGame(next);
    return {...emptyResult(next),npcReports:{}};
   }
   const r=executeMinuteWorld(worldState,{type:'encounter.start',npcId:offer.npcId,duration:offer.duration,...(offer.mode?{mode:offer.mode}:{})});
   if(!r.ok)return {...r,state};
   const next={...r.state,initiative:answered};validateMinuteGame(next);
   return {...r,state:next};
  }
  const advancing=command?.type==='advance'||command?.type==='routine.advance';
  if(policy?.pending){
   if(advancing){
    check(Number.isSafeInteger(command.minutes)&&command.minutes>0&&command.minutes<=MINUTES_PER_WEEK,'INVALID_DURATION');
    return {...emptyResult(state),code:'INVITATION_PENDING',npcReports:{}};
   }
   check(false,'INVITATION_PENDING');
  }
  const aidScan=!!state.foodBank&&!!state.population?.actors.m.npcFood;
  const scan=!!policy?.enabled||!!state.npcSocial?.enabled||aidScan;
  if(!policy&&(!advancing||!scan))return executeMinuteWorld(state,command,null,metrics);
  const {initiative,...worldState}=state;
  if(!advancing||!scan){
   const r=executeMinuteWorld(worldState,command,null,metrics);
   if(!r.ok)return {...r,state};
   const next={...r.state,initiative:policy};validateMinuteGame(next);return {...r,state:next};
  }
  check(Number.isSafeInteger(command.minutes)&&command.minutes>0&&command.minutes<=MINUTES_PER_WEEK,'INVALID_DURATION');
  const end=addMinutes(state.timeline.minute,command.minutes);
  // A fresh scope is local to this one synchronous public transaction.
  // Never reuse a week owned by a previous call or by its input snapshot.
  // Single-slice/standalone commands retain the original full-clone path.
  const boundaries=createWorldBoundaryPlan(state.timeline.minute,end,nextInitiativeBoundary);
  const npcDraft=state.population&&boundaries.nextMinute<end?createNpcDraftScope():null;
  let current=worldState,nextPolicy=policy;
  const total={...emptyResult(worldState),npcReports:{},...(state.encounters?{encounterCompleted:null}:{})};
  while(current.timeline.minute<end){
   const from=current.timeline.minute,stop=aidScan?nextFoodBankBoundary(current,boundaries.nextMinute):boundaries.nextMinute;
   const before=current;
   const r=executeMinuteWorld(current,{...command,minutes:stop-from},npcDraft,metrics);
   if(!r.ok)return {...failure(state,{code:r.code,message:r.error}),state};
   mergeAdvance(total,r);current=r.state;
   const fixedBoundary=boundaries.reconcile(current.timeline.minute);
   if(aidScan&&r.elapsed){
    const arrivals=foodBankArrivals(before,current);
    if(fixedBoundary||arrivals.length){
     current=planWorldNpcAid(current,minuteActivities,(npc,cmd)=>executeMinuteActor(npc,cmd,undefined,false,npcDraft),fixedBoundary?null:arrivals);
     total.state=current;
    }
   }
   if(r.code==='EVENT_PENDING'||isFoodBlock(r.code)||r.code==='CLOCK_HORIZON')break;
   if(fixedBoundary){
    // A real player-facing question takes precedence at this boundary;
    // otherwise eligible NPCs may reserve their own meeting silently.
    const offer=proposeInvitation({...current,...(nextPolicy?{initiative:nextPolicy}:{})},activities,minuteDurations);
    if(offer){nextPolicy=recordInvitation(nextPolicy,offer);total.code='INVITATION_PENDING';break;}
    const sessions=proposeNpcEncounters(current,activities,minuteDurations);
    for(const session of sessions)current=reserveNpcEncounter(current,session,(npc,cmd)=>executeMinuteActor(npc,cmd,undefined,false,npcDraft));
    if(sessions.length)validateMinuteGame(current);
   }
   if(!r.elapsed||(command.type==='advance'&&!current.timeline.activity))break;
  }
  const next={...current,...(nextPolicy?{initiative:nextPolicy}:{})};
  validateMinuteGame(next);
  check(next.timeline.minute-state.timeline.minute===total.elapsed,'TIME_CONSERVATION');
  check(total.receipts.reduce((n,x)=>n+BigInt(x.deltaCents),0n)===BigInt(next.moneyCents)-BigInt(state.moneyCents),'MONEY_CONSERVATION');
  check(Object.values(total.activityMinutes).reduce((a,b)=>a+b,0)===total.elapsed,'ACTIVITY_TIME_CONSERVATION');
  for(const p of Object.values(total.npcReports))check(p.elapsed===total.elapsed,'NPC_TIME_CONSERVATION');
  return {...total,state:next};
 }catch(e){return failure(state,e);}
}

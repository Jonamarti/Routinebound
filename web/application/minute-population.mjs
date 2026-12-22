// #38 A: two persistent actors, using the same actor engine as Alex.
// The world clock is authoritative. A record stores an activity and actor
// components, never a second current timestamp. Rendering does not advance it.
import {npcIdentity,strangerIds,generatedIds,districtResidentIds,cityResidentIds,urbanResidentIds,scaleResidentIds,isScaleNpc,isGeneratedNpc} from '../domain/npc-identities.mjs';
import {validMinute,MINUTES_PER_WEEK,clockParts} from '../domain/clock.mjs';
import {studentShift,studentEmploymentWeek,sameWeek,validateScheduledWorkCapacity} from '../domain/student-employment.mjs';
import {validateDistrictRoster,residentSiteOptions} from '../domain/district.mjs';
import {prospectiveDistrictWeek} from '../domain/district-expansion-plan.mjs';
export const populationIds=Object.freeze(['m','f']);
const expandedIds=Object.freeze([...populationIds,...strangerIds]);
const generatedCohortIds=Object.freeze([...expandedIds,...generatedIds]);
const districtCohortIds=Object.freeze([...generatedCohortIds,...districtResidentIds]);
const cityCohortIds=Object.freeze([...districtCohortIds,...cityResidentIds]);
const urbanCohortIds=Object.freeze([...cityCohortIds,...urbanResidentIds]);
const allIds=Object.freeze([...urbanCohortIds,...scaleResidentIds]);
const scaleTargets=new Set([250,500,1000]);
export const activePopulationIds=population=>population?.actors?allIds.filter(id=>Object.hasOwn(population.actors,id)):[];
export const neighborhoodEnabled=population=>strangerIds.every(id=>Object.hasOwn(population?.actors??{},id));
export const generatedNeighborhoodEnabled=population=>generatedIds.every(id=>Object.hasOwn(population?.actors??{},id));
export const districtPopulationEnabled=population=>districtResidentIds.every(id=>Object.hasOwn(population?.actors??{},id));
export const cityPopulationEnabled=population=>cityResidentIds.every(id=>Object.hasOwn(population?.actors??{},id));
export const urbanPopulationEnabled=population=>urbanResidentIds.every(id=>Object.hasOwn(population?.actors??{},id));
export const studentEmploymentEnabled=population=>!!population&&Object.hasOwn(population,'studentEmploymentSince');
export const npcActivationMinute=(population,id)=>isScaleNpc(id)?population.scaleSince:urbanResidentIds.includes(id)?population.urbanSince:cityResidentIds.includes(id)?population.citySince:districtResidentIds.includes(id)?population.districtSince:generatedIds.includes(id)?population.generatedSince:strangerIds.includes(id)?population.neighborhoodSince:0;
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const elenaWork=['sleep','sleep','sleep','sleep','sleep','sleep','hygiene','eat','travel','work','work','work','work','work','work','work','work','travel','eat','rest','social','travel','eat','sleep'];
const elenaFree=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','social','social','travel','eat','rest','rest','rest','travel','social','travel','eat','rest','sleep'];
const saraStudy=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','study','study','study','study','travel','eat','rest','travel','train','travel','social','travel','eat','sleep'];
const saraFree=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','train','travel','eat','rest','travel','social','social','travel','rest','rest','eat','rest','sleep'];
const ikerWork=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','work','work','work','work','work','work','work','work','travel','eat','travel','social','travel','sleep'];
const noraStudy=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','study','study','study','study','travel','eat','rest','travel','train','travel','social','travel','eat','sleep'];
export function npcWeek(id){
 check(allIds.includes(id),'UNKNOWN_NPC');
 if(isScaleNpc(id)||urbanResidentIds.includes(id))return prospectiveDistrictWeek(npcIdentity(id));
 if(isGeneratedNpc(id)){
  const i=generatedIds.includes(id)?generatedIds.indexOf(id):districtResidentIds.includes(id)?generatedIds.length+districtResidentIds.indexOf(id):generatedIds.length+districtResidentIds.length+cityResidentIds.indexOf(id),student=npcIdentity(id).job==='Estudiante';
  const weekday=student?(i%4===1?saraStudy:noraStudy):(i%4===0?elenaWork:ikerWork);
  return Array.from({length:7},(_,d)=>[...(d<5?weekday:(d+i)%2===0?elenaFree:saraFree)]);
 }
 return Array.from({length:7},(_,d)=>[...(id==='m'?(d<5?elenaWork:elenaFree):id==='f'?(d<5?saraStudy:saraFree):id==='n1'?(d<5?ikerWork:elenaFree):(d<5?noraStudy:saraFree))]);
}
// Cache only a canonical reference built from a frozen generated/stranger
// identity, never from a saved actor or its mutable week. Legacy world.npcs
// are mutable definitions, so deliberately recompute their templates.
const employedTemplates=new Map();
function expectedEmployedWeek(id,identity){
 if(!Object.isFrozen(identity))return studentEmploymentWeek(npcWeek(id),identity);
 let week=employedTemplates.get(id);
 if(!week){
  week=Object.freeze(studentEmploymentWeek(npcWeek(id),identity).map(day=>Object.freeze(day)));
  employedTemplates.set(id,week);
 }
 return week;
}
function pack(actor){const {timeline,...state}=actor;return {...state,activity:timeline.activity};}
export function unpackNpc(record,minute){
 const {activity,...state}=record;
 return {...state,timeline:{minute,activity}};
}
export function createPopulation(minute,createActor){
 check(validMinute(minute),'INVALID_MINUTE');
 const actors={};
 for(const id of populationIds){
  const actor=createActor({profile:'learning',minute,week:npcWeek(id),walking:true,...residentSiteOptions(npcIdentity(id))});
  // Individual provisional savings, not transfers out of Alex's wallet.
  // Housing in this cut represents each person's living-cost contribution.
  if(id==='f')actor.moneyCents='60000';
  actors[id]=pack(actor);
 }
 return {version:1,actors};
}
export function expandPopulation(population,minute,createActor){
 check(!neighborhoodEnabled(population),'NEIGHBORHOOD_ALREADY_ENABLED');
 const actors={...population.actors};
 for(const id of strangerIds){
  const actor=createActor({profile:'learning',minute,week:npcWeek(id),walking:true,...residentSiteOptions(npcIdentity(id))});
  actor.moneyCents=id==='n1'?'50000':'65000';actors[id]=pack(actor);
 }
 return {...population,actors,neighborhoodSince:minute};
}
export function expandGeneratedNeighborhood(population,minute,createActor){
 check(neighborhoodEnabled(population),'NEIGHBORHOOD_REQUIRED');
 check(!generatedNeighborhoodEnabled(population),'GENERATED_NEIGHBORHOOD_ALREADY_ENABLED');
 const actors={...population.actors};
 for(const [i,id] of generatedIds.entries()){
  const actor=createActor({profile:'learning',minute,week:npcWeek(id),walking:true,...residentSiteOptions(npcIdentity(id))});
  // Initial individual savings, not historical wages or transfers.
  actor.moneyCents=String(45000+2500*((i*7+3)%9));actors[id]=pack(actor);
 }
 return {...population,version:2,actors,generatedSince:minute};
}
export function expandDistrictPopulation(population,minute,createActor){
 check(generatedNeighborhoodEnabled(population),'GENERATED_NEIGHBORHOOD_REQUIRED');
 check(!districtPopulationEnabled(population),'DISTRICT_POPULATION_ALREADY_ENABLED');
 const actors={...population.actors};
 for(const [i,id] of districtResidentIds.entries()){
  const actor=createActor({profile:'learning',minute,week:npcWeek(id),walking:true,...residentSiteOptions(npcIdentity(id))});
  actor.moneyCents=String(45000+2500*((i*5+4)%11));actors[id]=pack(actor);
 }
 return {...population,version:3,actors,districtSince:minute};
}
// The larger district requires the already validated employment policy.
export function expandCityPopulation(population,minute,createActor){
 check(districtPopulationEnabled(population),'DISTRICT_POPULATION_REQUIRED');
 check(studentEmploymentEnabled(population),'STUDENT_EMPLOYMENT_REQUIRED');
 check(!cityPopulationEnabled(population),'CITY_POPULATION_ALREADY_ENABLED');
 const actors={...population.actors};
 for(const [i,id] of cityResidentIds.entries()){
  const identity=npcIdentity(id),shift=studentShift(identity),base=npcWeek(id);
  const actor=createActor({profile:'learning',minute,walking:true,
   week:shift?studentEmploymentWeek(base,identity):base,
   ...residentSiteOptions(identity),...(shift?{workplace:shift.workplace}:{})});
  actor.moneyCents=String(45000+2500*((i*7+2)%11));actors[id]=pack(actor);
 }
 validateScheduledWorkCapacity(actors);
 return {...population,version:4,actors,citySince:minute};
}
// The fourth cohort uses precisely the prospective allocation verified in L6b.
export function expandUrbanPopulation(population,minute,createActor){
 check(cityPopulationEnabled(population),'CITY_POPULATION_REQUIRED');
 check(studentEmploymentEnabled(population),'STUDENT_EMPLOYMENT_REQUIRED');
 check(!urbanPopulationEnabled(population),'URBAN_POPULATION_ALREADY_ENABLED');
 const actors={...population.actors};
 for(const [i,id] of urbanResidentIds.entries()){
  const identity=npcIdentity(id),shift=studentShift(identity),base=npcWeek(id);
  const actor=createActor({profile:'learning',minute,walking:true,
   week:shift?studentEmploymentWeek(base,identity):base,
   ...residentSiteOptions(identity),...(shift?{workplace:shift.workplace}:{})});
  // Initial individual savings at activation, not backdated wages.
  actor.moneyCents=String(45000+2500*((i*7+5)%11));actors[id]=pack(actor);
 }
 validateScheduledWorkCapacity(actors);
 return {...population,version:5,actors,urbanSince:minute};
}
// Experimental fresh fixture only: one immutable expansion from 100 NPC.
export function expandScalePopulation(population,minute,createActor,target){
 check(urbanPopulationEnabled(population)&&studentEmploymentEnabled(population),'URBAN_POPULATION_REQUIRED');
 check(!Object.hasOwn(population,'scaleSince')&&scaleTargets.has(target),'INVALID_SCALE_TARGET');
 check(minute===0,'SCALE_FRESH_WORLD_REQUIRED');
 const actors={...population.actors};
 for(const [i,id] of scaleResidentIds.slice(0,target-100).entries()){
  const identity=npcIdentity(id),shift=studentShift(identity),base=npcWeek(id);
  const actor=createActor({profile:'learning',minute,walking:true,
   week:shift?studentEmploymentWeek(base,identity):base,
   ...residentSiteOptions(identity),...(shift?{workplace:shift.workplace}:{})});
  actor.moneyCents=String(45000+2500*((i*7+5)%11));actors[id]=pack(actor);
 }
 validateScheduledWorkCapacity(actors);
 return {...population,version:6,actors,scaleSince:minute,scaleTarget:target};
}
// Opt-in from a committed boundary. Existing money, identity, activity,
 // needs and relationship history are never rewritten by the new contract.
export function enableStudentEmployment(population,minute){
 check(districtPopulationEnabled(population),'DISTRICT_POPULATION_REQUIRED');
 check(!studentEmploymentEnabled(population),'STUDENT_EMPLOYMENT_ALREADY_ENABLED');
 const actors={...population.actors};
 for(const id of activePopulationIds(population)){
  const identity=npcIdentity(id),shift=studentShift(identity);
  if(!shift)continue;
  const record=actors[id],base=npcWeek(id);
  check(sameWeek(record.week,base),'STUDENT_ROUTINE_CUSTOM');
  check(record.activity?.id!=='work','STUDENT_EMPLOYMENT_BUSY');
  actors[id]={...record,week:studentEmploymentWeek(base,identity),...(shift.workplace!=='work'?{workplace:shift.workplace}:{})};
 }
 validateScheduledWorkCapacity(actors);
 return {...population,actors,studentEmploymentSince:minute};
}
export function validatePopulation(population,minute,validateActor,scope=null,metrics=null,monthlyPayroll=undefined){
 const expanded=neighborhoodEnabled(population),generated=generatedNeighborhoodEnabled(population),district=districtPopulationEnabled(population),city=cityPopulationEnabled(population),urban=urbanPopulationEnabled(population),employed=studentEmploymentEnabled(population);
 const scaled=Object.hasOwn(population??{},'scaleSince');
 const expectedIds=scaled?allIds.slice(0,population.scaleTarget):urban?urbanCohortIds:city?cityCohortIds:district?districtCohortIds:generated?generatedCohortIds:expanded?expandedIds:populationIds;
 check(population&&population.version===(scaled?6:urban?5:city?4:district?3:generated?2:1)&&Object.keys(population).length===(urban?7:city?6:district?5:generated?4:expanded?3:2)+(employed?1:0)+(scaled?2:0)&&
  (scaled?urban&&scaleTargets.has(population.scaleTarget)&&population.scaleSince===0&&population.urbanSince===0:!Object.hasOwn(population,'scaleTarget'))&&
  population.actors&&typeof population.actors==='object'&&!Array.isArray(population.actors)&&
  (expanded?validMinute(population.neighborhoodSince)&&population.neighborhoodSince<=minute:!Object.hasOwn(population,'neighborhoodSince'))&&
  (generated?expanded&&validMinute(population.generatedSince)&&population.generatedSince>=population.neighborhoodSince&&population.generatedSince<=minute:!Object.hasOwn(population,'generatedSince'))&&
  (district?generated&&validMinute(population.districtSince)&&population.districtSince>=population.generatedSince&&population.districtSince<=minute:!Object.hasOwn(population,'districtSince'))&&
  (!employed||district&&validMinute(population.studentEmploymentSince)&&population.studentEmploymentSince>=population.districtSince&&population.studentEmploymentSince<=minute)&&
  (city?employed&&district&&validMinute(population.citySince)&&population.citySince>=population.studentEmploymentSince&&population.citySince<=minute:!Object.hasOwn(population,'citySince'))&&
  (urban?city&&employed&&validMinute(population.urbanSince)&&population.urbanSince>=population.citySince&&population.urbanSince<=minute:!Object.hasOwn(population,'urbanSince'))&&
  Object.keys(population.actors).length===expectedIds.length&&expectedIds.every(id=>Object.hasOwn(population.actors,id))&&
  populationIds.every(id=>Object.hasOwn(population.actors,id)),'INVALID_POPULATION');
 const ids=expectedIds;
 const identities=ids.map(npcIdentity),roster=[npcIdentity('p'),...identities];
 if(scope)scope.validateRoster(roster,metrics);
 else{if(metrics)metrics.npcRosterChecks++;validateDistrictRoster(roster);}
 for(const [index,id] of ids.entries()){
  const identity=identities[index],record=population.actors[id];
  check(identity&&record&&Object.hasOwn(record,'activity')&&
   !Object.hasOwn(record,'timeline')&&!Object.hasOwn(record,'population')&&!Object.hasOwn(record,'encounters')&&!Object.hasOwn(record,'relationships')&&!Object.hasOwn(record,'initiative')&&!Object.hasOwn(record,'automaticHydration')&&!Object.hasOwn(record,'npcSocial')&&!Object.hasOwn(record,'foodBank'),'INVALID_NPC_RECORD');
  if(monthlyPayroll!==undefined){
   check(monthlyPayroll===null?!Object.hasOwn(record,'monthlyPayroll'):
    record.monthlyPayroll?.payDay===monthlyPayroll.payDay&&
    record.monthlyPayroll.activatedAt>=monthlyPayroll.activatedAt&&
    record.monthlyPayroll.activatedAt>=npcActivationMinute(population,id),
    'NPC_PAYROLL_POLICY_MISMATCH');
  }
  check(Object.hasOwn(record,'npcFood')===Object.hasOwn(population.actors.m,'npcFood'),'NPC_FOOD_POLICY_MISMATCH');
  const actor=unpackNpc(record,minute);
  const shift=employed?studentShift(identity):null;
  const sites={...residentSiteOptions(identity),...(shift&&shift.workplace!=='work'?{workplace:shift.workplace}:{})};
  check(actor.residenceUnit===sites.residenceUnit&&actor.workplace===sites.workplace&&actor.studyPlace===sites.studyPlace&&actor.socialPlace===sites.socialPlace&&actor.trainingPlace===sites.trainingPlace,'INVALID_NPC_SITES');
  validateActor(actor);
  if(shift){
   const expected=expectedEmployedWeek(id,identity);
   if(metrics&&!scope)metrics.npcStudentWeekChecks++;
   check(scope?scope.validateStudentWeek(actor.week,expected,sameWeek,metrics):sameWeek(actor.week,expected),'INVALID_STUDENT_SHIFT');
   const a=actor.timeline.activity;
   if(a?.id==='work'){
    const p=clockParts(a.start);
    check(a.start>=Math.max(population.studentEmploymentSince,npcActivationMinute(population,id))&&p.dayIndex<5&&p.hour>=shift.startHour&&p.hour<shift.endHour&&a.end<=60*(p.legacyHour+1),'INVALID_STUDENT_SHIFT');
   }
  }
  if(isGeneratedNpc(id)){
   const since=npcActivationMinute(population,id);
   check((!actor.timeline.activity||actor.timeline.activity.start>=since)&&
    (actor.servedSlot===null||actor.servedSlot>=Math.floor(since/60)),'INVALID_NPC_ACTIVATION');
  }
  check(!Object.hasOwn(actor,'routineSchedule'),'INVALID_NPC_ROUTINE_SCHEDULE');
  check(actor.food===null&&actor.modules.learning&&!actor.modules.events&&actor.event===null&&
   actor.mobility&&Object.keys(actor.mobility).length===2&&
   (!actor.timeline.activity?.route||actor.timeline.activity.route.mode==='walk'),'INVALID_NPC_PROFILE');
 }
 if(employed){
  if(scope)scope.validateWorkCapacity(population.actors,validateScheduledWorkCapacity,metrics);
  else{if(metrics)metrics.npcWorkCapacityChecks++;validateScheduledWorkCapacity(population.actors);}
 }
 return true;
}
export function npcActor(state,id){
 const record=state.population?.actors[id];
 return record?unpackNpc(record,state.timeline.minute):null;
}
export function replaceNpcActor(population,id,actor){
 check(allIds.includes(id)&&Object.hasOwn(population.actors,id),'UNKNOWN_NPC');
 return {...population,actors:{...population.actors,[id]:pack(actor)}};
}
function mergeReport(report,r){
 report.elapsed+=r.elapsed;report.paid+=r.paid;report.practice+=r.practice;
 report.receipts.push(...r.receipts);report.decisions.push(...r.decisions);
 for(const k of ['payrollAccruals','payrollPayments'])if(r[k])(report[k]??=[]).push(...r[k]);
 for(const [id,n] of Object.entries(r.activityMinutes))report.activityMinutes[id]=(report.activityMinutes[id]??0)+n;
 report.walkedMeters+=r.travelMeters.walk;
 if(r.automaticWaterMinutes)report.automaticWaterMinutes=(report.automaticWaterMinutes??0)+r.automaticWaterMinutes;
 if(r.secondaryMinutes){report.secondaryMinutes??={};report.secondaryPractice=(report.secondaryPractice??0)+r.secondaryPractice;
  for(const [id,n] of Object.entries(r.secondaryMinutes))report.secondaryMinutes[id]=(report.secondaryMinutes[id]??0)+n;}
}
export function advancePopulation(population,from,elapsed,executeActor){
 check(validMinute(from)&&Number.isSafeInteger(elapsed)&&elapsed>=0&&elapsed<=MINUTES_PER_WEEK&&validMinute(from+elapsed),'INVALID_POPULATION_WINDOW');
 if(!elapsed)return {population,reports:{}};
 const end=from+elapsed,actors={},reports={};
 // A shared conversation is reserved by the world transaction in both
 // actor schedules before either advances. Their remaining intervals are
 // independent. Process in stable identity order, not per rendered frame.
 for(const id of activePopulationIds(population)){
  let actor=unpackNpc(population.actors[id],from);
  const initialMoney=actor.moneyCents,initialPending=actor.monthlyPayroll?.pendingCents;
  const report={elapsed:0,paid:0,practice:0,walkedMeters:0,receipts:[],decisions:[],activityMinutes:{}};
  const execute=command=>{
   const r=executeActor(actor,command,id);
   check(r.ok,'NPC_ADVANCE_FAILED:'+id+':'+r.code);
   actor=r.state;mergeReport(report,r);return r;
  };
  while(actor.timeline.minute<end){
   const r=execute({type:'routine.advance',minutes:end-actor.timeline.minute});
   if(actor.timeline.minute===end)break;
   // An actor can run out of money between starting and completing a meal.
   // Preserve elapsed time; cancel that blocked action, then replan.
   if(r.code==='INSUFFICIENT_FUNDS'&&actor.timeline.activity){
    execute({type:'activity.cancel'});continue;
   }
   // At the finite save horizon, the next whole scheduled activity may
   // not fit. Rest only for the remaining representable minutes.
   if(r.code==='CLOCK_HORIZON'&&!actor.timeline.activity){
    execute({type:'activity.start',id:'rest',duration:end-actor.timeline.minute});
    execute({type:'advance',minutes:end-actor.timeline.minute});break;
   }
   check(false,'NPC_ADVANCE_FAILED:'+id+':'+r.code);
  }
  check(actor.timeline.minute===end&&report.elapsed===elapsed&&
   Object.values(report.activityMinutes).reduce((a,b)=>a+b,0)===elapsed,'NPC_TIME_CONSERVATION');
  check((report.automaticWaterMinutes??0)<=(report.secondaryMinutes?.water??0),'NPC_HYDRATION_CONSERVATION');
  check(Object.values(report.secondaryMinutes??{}).reduce((a,b)=>a+b,0)<=elapsed&&report.practice+(report.secondaryPractice??0)<=elapsed,'NPC_ATTENTION_CONSERVATION');
  check(report.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n)===BigInt(actor.moneyCents)-BigInt(initialMoney),'NPC_MONEY_CONSERVATION');
  if(actor.monthlyPayroll){
   const accrued=(report.payrollAccruals??[]).reduce((n,r)=>n+BigInt(r.amountCents),0n);
   const settled=(report.payrollPayments??[]).reduce((n,r)=>n+BigInt(r.amountCents),0n);
   check(BigInt(actor.monthlyPayroll.pendingCents)-BigInt(initialPending)===accrued-settled&&
    report.receipts.filter(r=>r.reason==='payroll.payment').reduce((n,r)=>n+BigInt(r.deltaCents),0n)===settled&&
    (report.payrollAccruals??[]).reduce((n,r)=>n+r.paidMinutes,0)===report.paid,'NPC_PAYROLL_CONSERVATION');
  }
  actors[id]=pack(actor);reports[id]=report;
 }
 return {population:{...population,actors},reports};
}

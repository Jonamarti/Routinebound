// #124 B: one authoritative world bank. The actor engine owns elapsed
// activity time and physiology; this layer settles the shared institution.
// Both inventory resolutions use one shared stock and completion frontier.
// NPC visits are scheduled at absolute decision boundaries or arrivals.
import {addMinutes,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {createFoodBank,advanceFoodBank,validateFoodBank,foodBankRules,settleFoodAidVisit,settleFoodAidClaims,bankStock} from '../domain/food-bank.mjs';
import {activePopulationIds,unpackNpc} from './minute-population.mjs';
import {planNpcFoodAid} from '../domain/npc-food-aid-plan.mjs';
import {forecastMinuteFood} from '../domain/minute-food.mjs';

export const aidActivityId='aid.collect';
export const aidActivity=Object.freeze({label:'Recoger ayuda alimentaria',place:'food-bank',energy:-1});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const received=(food,p)=>food?.aidReceived?.[p]??0;

const products=['rice','vegetables'];
const inFlight=a=>a?.id===aidActivityId||a?.id==='travel'&&a.destination===aidActivity.place;
function validateVisit(a,b){
 if(a?.id===aidActivityId)check(a.start>=b.activatedAt&&a.end-a.start===b.rules.visitMinutes&&
  Math.floor(a.start/MINUTES_PER_DAY)===Math.floor(a.end/MINUTES_PER_DAY)&&
  a.start%MINUTES_PER_DAY>=b.rules.openMinute&&a.end%MINUTES_PER_DAY<=b.rules.closeMinute,'AID_VISIT_TIME');
}
export function validateWorldFoodBank(s){
 const b=s.foodBank,active=s.timeline.activity,records=s.population?.actors??{};
 if(!Object.hasOwn(s,'foodBank')){
  check(active?.id!==aidActivityId&&products.every(p=>received(s.food,p)===0)&&
   Object.values(records).every(n=>n.activity?.id!==aidActivityId&&(n.npcFood?.donated??0)===0),'AID_BANK_REQUIRED');
  return true;
 }
 validateFoodBank(b);
 check(s.food&&s.mobility&&b.id==='food-bank'&&b.place===aidActivity.place&&
  b.rules.visitMinutes===foodBankRules.visitMinutes&&b.throughMinute===s.timeline.minute,'AID_WORLD_STATE');
 validateVisit(active,b);
 let donated=0;
 for(const [id,n] of Object.entries(records)){
  check(!Object.hasOwn(n,'foodBank')&&products.every(p=>received(n.food,p)===0),'AID_PRIVATE_BANK_FORBIDDEN');
  if(n.activity?.id===aidActivityId){check(n.npcFood,'AID_INVENTORY_REQUIRED');validateVisit(n.activity,b);}
  const quantity=n.npcFood?.donated??0;
  check(Number.isSafeInteger(quantity)&&quantity>=0&&quantity%b.rules.packagePortions===0&&
   (quantity>0)===Object.hasOwn(b.lastVisitByActor,id),'AID_WORLD_CONSERVATION');
  donated+=quantity;check(Number.isSafeInteger(donated),'AID_WORLD_CONSERVATION');
 }
 check(Object.keys(b.lastVisitByActor).every(id=>id==='p'||Object.hasOwn(records,id))&&
  (received(s.food,'rice')>0)===Object.hasOwn(b.lastVisitByActor,'p')&&
  products.every(p=>b.given[p]===received(s.food,p)+donated),'AID_WORLD_CONSERVATION');
 return true;
}

export function enableWorldFoodBank(s){
 check(!Object.hasOwn(s,'foodBank'),'AID_ALREADY_ENABLED');
 check(s.food&&s.mobility,'AID_INVENTORY_AND_MOBILITY_REQUIRED');
 check(!s.event&&!s.initiative?.pending,'AID_DECISION_PENDING');
 check(!s.timeline.activity,'ACTIVITY_BUSY');
 const created=createFoodBank({minute:s.timeline.minute});
 const next={...structuredClone(s),foodBank:created.bank};
 validateWorldFoodBank(next);
 return {state:next,aidReceipts:created.receipts};
}

// At authorization, use a pure completion quote to test hours, stock,
// cooldown, need, capacity and spoilage. This is not a collection; the
// authoritative transfer is repeated against committed facts at completion.
export function authorizeFoodBankVisit(s){
 check(s.foodBank,'AID_BANK_REQUIRED');
 check(!s.event&&!s.initiative?.pending,'AID_DECISION_PENDING');
 check(!s.timeline.activity,'ACTIVITY_BUSY');
 const from=s.timeline.minute,to=addMinutes(from,s.foodBank.rules.visitMinutes);
 const projected=advanceFoodBank(s.foodBank,to).bank;
 const visitor={...s,timeline:{minute:to,activity:null},food:forecastMinuteFood(s.food,from,to)};
 settleFoodAidVisit(projected,'p',visitor,{from,to});
 return {type:'activity.start',id:aidActivityId,duration:s.foodBank.rules.visitMinutes};
}

// Physical arrivals and completed collections are causal boundaries, not
// render-frame ends. Limit every actor to the same committed minute.
export function nextFoodBankBoundary(world,stop){
 if(!world.foodBank)return stop;
 const p=world.timeline.activity;
 if(p?.id===aidActivityId)stop=Math.min(stop,p.end);
 for(const n of Object.values(world.population?.actors??{})){
  if(n.npcFood&&inFlight(n.activity))stop=Math.min(stop,n.activity.end);
 }
 return stop;
}
export function foodBankArrivals(before,after){
 if(!before.foodBank)return [];
 return Object.entries(before.population?.actors??{}).filter(([id,n])=>
  n.npcFood&&n.activity?.id==='travel'&&n.activity.destination===before.foodBank.place&&
  n.activity.end===after.timeline.minute&&after.population?.actors[id]?.place===before.foodBank.place&&
  after.population.actors[id].activity===null).map(([id])=>id);
}

// Finite stock limits how many new visits the scheduler launches at once.
// This is an admission heuristic, not a reservation: the real decision
// still happens after each actor has completed the whole collection.
export function planWorldNpcAid(world,catalog,dispatch,onlyIds=null,materialize=null){
 const bank=world.foodBank,pop=world.population;
 if(!bank||!pop?.actors.m.npcFood)return world;
 let slots=Math.min(bank.rules.maxDailyVisits-bank.dayVisits,
  Math.floor(Math.min(...products.map(p=>bankStock(bank,p)))/bank.rules.packagePortions));
 slots-=Object.values(pop.actors).filter(n=>n.npcFood&&inFlight(n.activity)).length;
 if(world.timeline.activity?.id===aidActivityId)slots--;
 if(slots<=0)return world;
 let actors=null;
 for(const id of (onlyIds??activePopulationIds(pop)).slice().sort()){
  const source=(actors??pop.actors)[id];
  const actor=unpackNpc(source,world.timeline.minute);
  const plan=planNpcFoodAid(bank,id,actor,catalog);
  if(!plan)continue;
  let next=materialize?materialize(id):actor;
  if(next.timeline.activity){
   const canceled=dispatch(next,{type:'activity.cancel'});
   check(canceled.ok,canceled.code);next=canceled.state;
  }
  const started=dispatch(next,plan);
  check(started.ok&&started.elapsed===0&&started.receipts.length===0,'AID_PLAN_FAILED:'+started.code);
  const {timeline,...record}=started.state;
  actors??={...pop.actors};actors[id]={...record,activity:timeline.activity};
  if(--slots===0)break;
 }
 return actors?{...world,population:{...pop,actors}}:world;
}

// Called after the actual player and NPC prefix have been staged. All
// transfers and denied claims are part of the same world transaction.
export function settleFoodBankBoundary(before,r){
 if(!r.ok||!before.foodBank)return r;
 const to=r.state.timeline.minute;
 const advanced=advanceFoodBank(before.foodBank,to),claims=[];
 const claim=(actorId,visit,actor,report)=>{
  if(visit?.id!==aidActivityId||to<visit.end)return;
  check(to===visit.end&&!actor.timeline.activity&&report.activityMinutes[aidActivityId]===r.elapsed,'AID_COMPLETION_BOUNDARY');
  claims.push({actorId,actor,from:visit.start,to});
 };
 claim('p',before.timeline.activity,r.state,r);
 for(const [id,n] of Object.entries(before.population?.actors??{})){
  if(n.activity?.id!==aidActivityId||to<n.activity.end)continue;
  claim(id,n.activity,unpackNpc(r.state.population.actors[id],to),r.npcReports[id]);
 }
 const settled=settleFoodAidClaims(advanced.bank,claims);
 let state={...r.state,foodBank:settled.bank},actors=null;
 for(const t of settled.transfers){
  if(t.actorId==='p')state.food=t.food;
  else{
   actors??={...state.population.actors};
   actors[t.actorId]={...actors[t.actorId],npcFood:t.npcFood};
  }
 }
 if(actors)state.population={...state.population,actors};
 const receipts=[...advanced.receipts,...settled.transfers.map(t=>t.receipt),...settled.denials];
 validateWorldFoodBank(state);
 return {...r,state,...(receipts.length?{aidReceipts:receipts}:{})};
}

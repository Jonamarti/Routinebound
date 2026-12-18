// #124 B: one authoritative world bank. The actor engine owns elapsed
// activity time and physiology; this layer settles the shared institution.
// Initial integration supports Alex's manual visit only, with NPCs advancing
// normally beside him. Autonomous NPC claims will join this same frontier.
import {addMinutes,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {createFoodBank,advanceFoodBank,validateFoodBank,foodBankRules,settleFoodAidVisit} from '../domain/food-bank.mjs';
import {forecastMinuteFood} from '../domain/minute-food.mjs';

export const aidActivityId='aid.collect';
export const aidActivity=Object.freeze({label:'Recoger ayuda alimentaria',place:'food-bank',energy:-1});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const received=(food,p)=>food?.aidReceived?.[p]??0;

export function validateWorldFoodBank(s){
 const b=s.foodBank,active=s.timeline.activity;
 if(!Object.hasOwn(s,'foodBank')){
  check(active?.id!==aidActivityId&&['rice','vegetables'].every(p=>received(s.food,p)===0),'AID_BANK_REQUIRED');
  return true;
 }
 validateFoodBank(b);
 check(s.food&&s.mobility&&b.id==='food-bank'&&b.place===aidActivity.place&&
  b.rules.visitMinutes===foodBankRules.visitMinutes&&b.throughMinute===s.timeline.minute,'AID_WORLD_STATE');
 // This cut deliberately rejects any unaccounted external withdrawal.
 // Extend to sum the packed NPC inventories once they own real food.
 check(Object.values(s.population?.actors??{}).every(n=>!Object.hasOwn(n,'foodBank')&&n.activity?.id!==aidActivityId&&
  ['rice','vegetables'].every(p=>received(n.food,p)===0)),'AID_PRIVATE_BANK_FORBIDDEN');
 if(active?.id===aidActivityId)check(active.start>=b.activatedAt&&active.end-active.start===b.rules.visitMinutes&&
  Math.floor(active.start/MINUTES_PER_DAY)===Math.floor(active.end/MINUTES_PER_DAY)&&
  active.start%MINUTES_PER_DAY>=b.rules.openMinute&&active.end%MINUTES_PER_DAY<=b.rules.closeMinute,'AID_VISIT_TIME');
 check(Object.keys(b.lastVisitByActor).every(id=>id==='p')&&
  ['rice','vegetables'].every(p=>b.given[p]===received(s.food,p)),'AID_WORLD_CONSERVATION');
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

// Called once per effective world prefix, never per actor. The caller
// publishes the returned actor/world and NPC changes atomically.
export function settleFoodBankBoundary(before,r){
 if(!r.ok||!before.foodBank)return r;
 const to=r.state.timeline.minute;
 const advanced=advanceFoodBank(before.foodBank,to);
 let food=r.state.food,bank=advanced.bank;
 const receipts=[...advanced.receipts];
 const visit=before.timeline.activity;
 if(visit?.id===aidActivityId&&to>=visit.end){
  check(to===visit.end&&!r.state.timeline.activity&&
   r.activityMinutes[aidActivityId]===r.elapsed,'AID_COMPLETION_BOUNDARY');
  const settled=settleFoodAidVisit(bank,'p',r.state,{from:visit.start,to});
  bank=settled.bank;food=settled.food;receipts.push(settled.receipt);
 }
 const state={...r.state,food,foodBank:bank};
 validateWorldFoodBank(state);
 return {...r,state,...(receipts.length?{aidReceipts:receipts}:{})};
}

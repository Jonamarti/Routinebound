// #124 D: a lightweight visit decision, not a second household simulator.
// Only run on an absolute world decision frontier or an actual bank arrival.
// The world owner starts the returned action, advances its real duration,
// and arbitrates completed claims against shared stock.
import {clockParts,MAX_MINUTE,MINUTES_PER_DAY} from './clock.mjs';
import {foodAidEligibility,bankStock} from './food-bank.mjs';
import {npcFoodRules} from './npc-food.mjs';
import {minutePlannedAt} from './minute-routines.mjs';
import {actorHomePlace,actorMayUsePlace,requiredActivityPlace} from './district.mjs';
import {nodePosition,planWalking} from './walking.mjs';
const protectedSlot=id=>['work','sleep','study'].includes(id);

export function planNpcFoodAid(bank,id,actor,catalog){
 const now=actor.timeline.minute,a=actor.timeline.activity,r=bank.rules;
 if(!actor.npcFood||actor.food||actor.event||actor.place===null||
  actor.mobility?.position?.node!==actor.place||a?.secondary||(a&&a.id!=='rest')||
  actor.npcFood.reserve>=r.reservePortions||actor.npcFood.reserve+r.packagePortions>npcFoodRules.capacity||
  protectedSlot(minutePlannedAt(actor.week,now)))return null;
 const shortfall=r.reservePortions-actor.npcFood.reserve;
 if(BigInt(actor.moneyCents)>=BigInt(shortfall)*BigInt(npcFoodRules.portionCostCents))return null;
 if(!foodAidEligibility(bank,actor).eligible||bank.dayVisits>=r.maxDailyVisits||
  ['rice','vegetables'].some(p=>bankStock(bank,p)<r.packagePortions))return null;
 const dayStart=now-now%MINUTES_PER_DAY;
 if(!actorMayUsePlace(actor,bank.place))return null;
 const outbound=planWalking(nodePosition(actor.place),bank.place);
 const arrival=now+outbound.duration,to=arrival+r.visitMinutes;
 if(arrival<dayStart+r.openMinute||to>dayStart+r.closeMinute||to>MAX_MINUTE)return null;
 const last=Object.hasOwn(bank.lastVisitByActor,id)?bank.lastVisitByActor[id]:null;
 if(last!==null&&arrival<last+r.cooldownMinutes)return null;
 // Protect actual upcoming obligations, including the onward walking leg.
 // A two-hour planning horizon keeps this inexpensive even at city scale.
 let deadline=Math.min(MAX_MINUTE,now+120),nextPlace=actorHomePlace(actor);
 const hour=clockParts(now).legacyHour;
 for(let t=(hour+1)*60;t<=deadline;t+=60){
  const next=minutePlannedAt(actor.week,t);
  if(protectedSlot(next)){
   deadline=t;nextPlace=requiredActivityPlace(actor,next,catalog[next])??nextPlace;break;
  }
 }
 if(!actorMayUsePlace(actor,nextPlace))return null;
 const onward=planWalking(nodePosition(bank.place),nextPlace);
 if(to+onward.duration>deadline)return null;
 return outbound.duration?{type:'activity.start',id:'travel',destination:bank.place,mode:'walk',duration:outbound.duration}:
  {type:'activity.start',id:'aid.collect',duration:r.visitMinutes};
}

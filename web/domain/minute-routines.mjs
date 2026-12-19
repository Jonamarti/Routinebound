// #32 D1: read-only selection of the next minute-native routine action.
// The existing weekly editor remains hourly; actions need not occupy an hour.
import {clockParts,MAX_MINUTE} from './clock.mjs';
import {readMinuteNeeds} from './minute-needs.mjs';
import {canAfford} from './economy.mjs';
import {npcCanEat} from './npc-food.mjs';
import {automaticTravelLeg,transportResources,resourcesAfterLeg} from './transport-policy.mjs';
import {requiredActivityPlace,actorHomePlace} from './district.mjs';

const discrete=new Set(['eat','water','hygiene']);
export function minutePlannedAt(week,minute){
 const p=clockParts(minute);return week[p.dayIndex][p.hour];
}
function nextPlace(s,catalog){
 const slot=clockParts(s.timeline.minute).legacyHour;
 for(let h=1;h<=168&&(slot+h)*60<=MAX_MINUTE;h++){
  const id=minutePlannedAt(s.week,(slot+h)*60);
  const place=requiredActivityPlace(s,id,catalog[id]);if(place)return place;
 }
 return s.place??actorHomePlace(s);
}
export function planMinuteRoutine(s,catalog,durations,{canEat=()=>s.npcFood?npcCanEat(s):canAfford(s.moneyCents,catalog.eat.costCents??'0')}={}){
 const p=clockParts(s.timeline.minute),planned=s.week[p.dayIndex][p.hour];
 const left=60-p.minute,served=s.servedSlot===p.legacyHour;
 const needs=readMinuteNeeds(s.needs);
 const select=(id,duration,reason,extra={})=>({id,duration,planned,reason,...extra});
 const protectedNow=planned==='work'||planned==='sleep';
 const nextMinute=(p.legacyHour+1)*60;
 const next=s.mobility&&!protectedNow&&nextMinute<=MAX_MINUTE?minutePlannedAt(s.week,nextMinute):null;
 const obligation=next==='work'||next==='sleep'?requiredActivityPlace(s,next,catalog[next]):null;
 const vehicles=transportResources(s);
 const legTo=(destination,from=s.place,resources=vehicles,maxMinutes=left,urgent=false,carDeadline=true,departureMinute=s.timeline.minute)=>
  automaticTravelLeg(s,destination,{from,...resources,maxMinutes,urgent,carDeadline,departureMinute,legacyDuration:durations.travel});
 const departure=obligation?legTo(obligation):null;
 // A bus has a fixed boarding time: waiting at home cannot shift its
 // departure. Reserve the actual last minute to start walking to the stop.
 const spare=departure?.mode==='bus'?Math.min(left,Math.max(0,departure.boardMinute-departure.accessMinutes-s.timeline.minute)):left-(departure?.duration??0);
 const decision=(leg,reason)=>select('travel',leg.duration,reason,{destination:leg.destination,mode:leg.mode,transportReason:leg.reason,...(leg.mode==='car'?{fuelMicrolitres:leg.fuelMicrolitres,fuelCostMicrocents:leg.fuelCostMicrocents}:leg.mode==='bus'?{fareCents:leg.fareCents,boardMinute:leg.boardMinute,arrivalMinute:leg.arrivalMinute}:{})});
 const idle=reason=>select('rest',spare,reason);
 const travel=(destination,reason='required_place',minimumAction=1)=>{
  const leg=legTo(destination,s.place,vehicles,protectedNow?0:left,protectedNow,protectedNow||destination===obligation);
  if(obligation&&destination!==obligation){
   const remaining=left-leg.duration-minimumAction;
   if(remaining<0||legTo(obligation,destination,resourcesAfterLeg(leg),remaining,false,true,s.timeline.minute+leg.duration+minimumAction).duration>remaining)return idle('reserved_departure');
  }
  return decision(leg,reason);
 };
 // Never take paid time or sleep to travel early. Flexible blocks reserve
 // an actual departure instead of merely forecasting an imaginary return.
 if(protectedNow){
  const place=requiredActivityPlace(s,planned,catalog[planned]);
  return s.place!==place?travel(place):select(planned,left,'scheduled');
 }
 if(departure?.duration>0&&(spare<=0||departure.duration>left))return decision(departure,'upcoming_obligation');
 // A discrete scheduled action is attempted once per hour slot, provided
 // its whole duration fits. A failed or unfinished action is not marked done.
 if(discrete.has(planned)&&!served){
  const a=catalog[planned],duration=durations[planned];
  const place=requiredActivityPlace(s,planned,a);
  if(place&&s.place!==place)return travel(place,'required_place',duration);
  if(planned==='eat'&&!canEat()){
   if(needs.hydration<30)return select('water',durations.water,'urgent_care');
   return idle(s.npcFood?'npc_food_unavailable':s.food?'no_prepared_meal':'unaffordable');
  }
  if(planned!=='eat'&&!canAfford(s.moneyCents,a.costCents??'0'))return idle('unaffordable');
  if(duration>spare)return idle(spare<left?'reserved_departure':'insufficient_slot');
  return select(planned,duration,'scheduled',{routineSlot:p.legacyHour});
 }
 // Flexible slots also accommodate ordinary care without interrupting an
 // already-running activity. All actions use the same transaction boundary.
 if(needs.hydration<30)return select('water',durations.water,'urgent_care');
 if(s.place===actorHomePlace(s)){
  if(planned!=='eat'&&needs.satiety<25&&durations.eat<=spare&&canEat())
   return select('eat',durations.eat,'urgent_care');
  if(planned!=='hygiene'&&needs.hygiene<20&&durations.hygiene<=spare)
   return select('hygiene',durations.hygiene,'urgent_care');
  if(needs.energy<12)return select('sleep',spare,'urgent_care');
 }
 if(discrete.has(planned))return idle('slot_served');
 if(planned==='travel'){
  const destination=nextPlace(s,catalog);
  return destination===s.place?idle('already_at_destination'):travel(destination,'scheduled');
 }
 const a=catalog[planned];
 const place=requiredActivityPlace(s,planned,a);
 if(place&&s.place!==place)return travel(place);
 return select(planned,spare,'scheduled');
}

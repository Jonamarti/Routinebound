// #32 D1: read-only selection of the next minute-native routine action.
// The existing weekly editor remains hourly; actions need not occupy an hour.
import {clockParts,MAX_MINUTE} from './clock.mjs';
import {readMinuteNeeds} from './minute-needs.mjs';
import {canAfford} from './economy.mjs';
import {automaticTravelLeg} from './transport-policy.mjs';

const discrete=new Set(['eat','water','hygiene']);
export function minutePlannedAt(week,minute){
 const p=clockParts(minute);return week[p.dayIndex][p.hour];
}
function nextPlace(s,catalog){
 const slot=clockParts(s.timeline.minute).legacyHour;
 for(let h=1;h<=168&&(slot+h)*60<=MAX_MINUTE;h++){
  const id=minutePlannedAt(s.week,(slot+h)*60);
  if(catalog[id].place)return catalog[id].place;
 }
 return s.place??'home';
}
export function planMinuteRoutine(s,catalog,durations,{canEat=()=>canAfford(s.moneyCents,catalog.eat.costCents??'0')}={}){
 const p=clockParts(s.timeline.minute),planned=s.week[p.dayIndex][p.hour];
 const left=60-p.minute,served=s.servedSlot===p.legacyHour;
 const needs=readMinuteNeeds(s.needs);
 const select=(id,duration,reason,extra={})=>({id,duration,planned,reason,...extra});
 const travel=(destination,reason='required_place')=>{
  const leg=automaticTravelLeg(s,destination,{maxMinutes:planned==='work'||planned==='sleep'?0:left,legacyDuration:durations.travel});
  return select('travel',leg.duration,reason,{destination,mode:leg.mode,transportReason:leg.reason});
 };
 const idle=reason=>select('rest',left,reason);
 // Ordinary care never replaces a scheduled work or sleep block in this
 // first cut. Compatible secondary actions during those blocks come later.
 if(planned==='work'||planned==='sleep'){
  const place=catalog[planned].place;
  return s.place!==place?travel(place):select(planned,left,'scheduled');
 }
 // A discrete scheduled action is attempted once per hour slot, provided
 // its whole duration fits. A failed or unfinished action is not marked done.
 if(discrete.has(planned)&&!served){
  const a=catalog[planned],duration=durations[planned];
  if(a.place&&s.place!==a.place)return travel(a.place);
  if(planned==='eat'&&!canEat()){
   if(needs.hydration<30)return select('water',durations.water,'urgent_care');
   return idle(s.food?'no_prepared_meal':'unaffordable');
  }
  if(planned!=='eat'&&!canAfford(s.moneyCents,a.costCents??'0'))return idle('unaffordable');
  if(duration>left)return idle('insufficient_slot');
  return select(planned,duration,'scheduled',{routineSlot:p.legacyHour});
 }
 // Flexible slots also accommodate ordinary care without interrupting an
 // already-running activity. All actions use the same transaction boundary.
 if(needs.hydration<30)return select('water',durations.water,'urgent_care');
 if(s.place==='home'){
  if(planned!=='eat'&&needs.satiety<25&&durations.eat<=left&&canEat())
   return select('eat',durations.eat,'urgent_care');
  if(planned!=='hygiene'&&needs.hygiene<20&&durations.hygiene<=left)
   return select('hygiene',durations.hygiene,'urgent_care');
  if(needs.energy<12)return select('sleep',left,'urgent_care');
 }
 if(discrete.has(planned))return idle('slot_served');
 if(planned==='travel'){
  const destination=nextPlace(s,catalog);
  return destination===s.place?idle('already_at_destination'):travel(destination,'scheduled');
 }
 const a=catalog[planned];
 if(a.place&&s.place!==a.place)return travel(a.place);
 return select(planned,left,'scheduled');
}

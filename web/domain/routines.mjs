// Pure routine planning: no money mutation, elapsed time, logging, UI or RNG.
import {prioritizeCare} from './needs.mjs';
import {validMinute,nextRoutineMonday} from './clock.mjs';

export const dayNames=Object.freeze(['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo']);
export const dayIndex=hour=>(Math.floor(hour/24)+1)%7; // 1 Jan 2030 is Tuesday
const weekday=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','work','work','work','work','work','work','travel','study','study','travel','train','travel','eat','sleep'];
const weekend=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','social','social','water','travel','eat','rest','rest','travel','train','travel','eat','rest','sleep'];
export function defaultWeek(){return Array.from({length:7},(_,d)=>[...(d<5?weekday:weekend)])}
export function validRoutine(r,catalog){return Array.isArray(r)&&r.length===24&&r.every(a=>Object.hasOwn(catalog,a))}
export function validWeek(w,catalog){return Array.isArray(w)&&w.length===7&&w.every(r=>validRoutine(r,catalog))}
// The minute engine needs a dense, string-valued week. Check its shape
// and catalogue in a single pass without allocating copies of every day.
// Keep the original hourly helpers and their legacy contracts unchanged.
export function validDenseWeek(week,catalog){
 if(!Array.isArray(week)||week.length!==7)return false;
 for(let d=0;d<7;d++){
  const day=week[d];if(!Array.isArray(day)||day.length!==24)return false;
  for(let h=0;h<24;h++){
   const id=day[h];if(typeof id!=='string'||!Object.hasOwn(catalog,id))return false;
  }
 }
 return true;
}
// The same pure replacement contract is used by both clock owners.
export function confirmedRoutineWeek(current,proposed,expected,catalog,clockMatches){
 if(!validDenseWeek(proposed,catalog)||!validDenseWeek(expected,catalog))
  throw Object.assign(new Error('INVALID_WEEK'),{code:'INVALID_WEEK'});
 if(!clockMatches||!current.every((day,d)=>day.every((id,h)=>id===expected[d][h])))
  throw Object.assign(new Error('ROUTINE_PREVIEW_STALE'),{code:'ROUTINE_PREVIEW_STALE'});
 return proposed.map(day=>[...day]);
}
// The saved schedule uses a minute timestamp in either clock owner.
export function validRoutineSchedule(q,minute,catalog){
 return !!q&&typeof q==='object'&&Object.keys(q).sort().join(',')==='at,createdAt,name,version,week'&&
  q.version===1&&validMinute(q.createdAt)&&q.createdAt<=minute&&
  validMinute(q.at)&&q.at===nextRoutineMonday(q.createdAt)&&
  typeof q.name==='string'&&q.name.length>0&&q.name.length<=80&&q.name.trim()===q.name&&
  validDenseWeek(q.week,catalog);
}
export function routineScheduleMatches(q,command,catalog){
 return command.expectedAt===q.at&&command.expectedCreatedAt===q.createdAt&&command.expectedName===q.name&&
  validDenseWeek(command.expectedWeek,catalog)&&q.week.every((day,d)=>day.every((id,h)=>id===command.expectedWeek[d][h]));
}
// Caller establishes the owner's activity/event/served-slot boundary.
export function activateScheduledWeek(state){
 const {routineSchedule,...world}=state;
 return {...world,week:routineSchedule.week.map(day=>[...day])};
}
export function plannedAt(s,h=s.hour){return s.week[dayIndex(h)][h%24]}
export function nextDestination(s,catalog){
 for(let h=1;h<=24;h++){
  const a=catalog[plannedAt(s,s.hour+h)];
  if(a.place)return a.place;
 }
 return s.place;
}

// canPay(cost) is a read-only query supplied by the accounting boundary.
// A decision is not a reservation or settlement; the engine executes exactly
// one outcome against the same state and the application verifies the delta.
// Current priority/fallback semantics intentionally match prototype 0.2.5.
export function planAction(s,action,catalog,canPay,canEat=()=>canPay(catalog.eat.costCents)){
 if(s.event)return {kind:'blocked',reason:'event_pending',planned:action};
 if(!Object.hasOwn(catalog,action))throw Error('activity');
 if(action==='travel')return {kind:'travel',reason:'explicit_travel',planned:action,destination:nextDestination(s,catalog)};
 const id=prioritizeCare(s,action,catalog[action].energy,canEat());
 const a=catalog[id];
 if(id==='eat'?!canEat():!canPay(a.costCents??'0'))return {kind:'activity',reason:'unaffordable',planned:action,actual:'rest'};
 if(a.place&&s.place!==a.place)return {kind:'travel',reason:'required_place',planned:action,destination:a.place};
 return {kind:'activity',reason:id===action?'scheduled':'urgent_care',planned:action,actual:id};
}

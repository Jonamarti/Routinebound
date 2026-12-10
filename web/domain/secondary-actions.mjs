// #32: one primary interval, at most one compatible secondary action.
// Secondary minutes are a subset of elapsed minutes, not extra time.
import {validMinute,addMinutes} from './clock.mjs';
import {NEED_SCALE} from './minute-needs.mjs';
export const waterCompatible=Object.freeze(['work','study','train','rest','social','domestic.cook']);
export const talkCompatible=Object.freeze(['work','study','train','rest','social']);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function secondaryAvailable(actor,id){
 const a=actor.timeline.activity;
 return !!a&&actor.place!==null&&!a.secondary&&!actor.event&&
  (id==='water'?waterCompatible:talkCompatible).includes(a.id);
}
export function attachSecondary(actor,id,duration){
 check(id==='water'||id==='conversation','UNKNOWN_SECONDARY');
 check(id==='water'?duration===1:[5,10,15].includes(duration),'INVALID_SECONDARY_DURATION');
 check(secondaryAvailable(actor,id),'SECONDARY_INCOMPATIBLE');
 const start=actor.timeline.minute,end=addMinutes(start,duration),a=actor.timeline.activity;
 check(end<=a.end,'SECONDARY_NO_TIME');
 return {...a,secondary:{id,start,end}};
}
export function validateSecondary(actor){
 const a=actor.timeline.activity;
 if(!a||!Object.hasOwn(a,'secondary'))return true;
 const b=a.secondary,now=actor.timeline.minute;
 check(b&&Object.keys(b).length===3&&
  (b.id==='water'||b.id==='conversation')&&
  (b.id==='water'?waterCompatible:talkCompatible).includes(a.id)&&actor.place!==null&&
  validMinute(b.start)&&validMinute(b.end)&&a.start<=b.start&&b.start<=now&&now<b.end&&b.end<=a.end&&
  (b.id==='water'?b.end-b.start===1:[5,10,15].includes(b.end-b.start)),'INVALID_SECONDARY');
 return true;
}
// Use the primary's original deterministic practice schedule. During talk,
// keep every second scheduled practice minute, not every second wall minute:
// e.g. a preexisting 50% practice rate becomes 25%, without parity aliasing.
// A remaining minute can practise social skill, but never both skills.
export function minuteAttention(activity,minute){
 const offset=minute-activity.start,p=activity.practicePercent;
 const before=Math.floor(offset*p/100),after=Math.floor((offset+1)*p/100);
 const scheduled=after>before;
 const b=activity.secondary;
 if(b?.id!=='conversation')return {primary:scheduled,social:false};
 const anchor=Math.floor((b.start-activity.start)*p/100);
 const primary=Math.floor((after-anchor)/2)>Math.floor((before-anchor)/2);
 return {primary,social:!primary};
}

// The same urgent hydration threshold as the ordinary routine planner.
// Select only at the beginning of an actual minute; no extra elapsed time.
export const automaticHydrationThreshold=30*NEED_SCALE;
export function shouldDrinkDuringActivity(actor){
 return actor.needs.hydration<automaticHydrationThreshold&&secondaryAvailable(actor,'water');
}

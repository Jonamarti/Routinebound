// Minute-native activity lifecycle. Pure state transitions; effects belong
// to the application transaction that consumes each returned elapsed slice.
import {validMinute,addMinutes,nextStep} from './clock.mjs';
function requireValue(ok,code){if(!ok)throw Object.assign(new RangeError(code),{code});}
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9._:-]{1,96}$/.test(id);
export function createTimeline(minute=0){
 requireValue(validMinute(minute),'INVALID_MINUTE');
 return {minute,activity:null};
}
export function validateTimeline(t){
 requireValue(t&&validMinute(t.minute)&&Object.hasOwn(t,'activity'),'INVALID_TIMELINE');
 const a=t.activity;
 if(a!==null){
  requireValue(a&&validId(a.id)&&validMinute(a.start)&&validMinute(a.end)&&
   a.start<=t.minute&&t.minute<a.end,'INVALID_ACTIVE_ACTIVITY');
 }
 return true;
}
export function startActivity(t,id,duration){
 validateTimeline(t);requireValue(t.activity===null,'ACTIVITY_BUSY');
 requireValue(validId(id),'INVALID_ACTIVITY_ID');
 requireValue(Number.isSafeInteger(duration)&&duration>0,'INVALID_DURATION');
 return {minute:t.minute,activity:{id,start:t.minute,end:addMinutes(t.minute,duration)}};
}
export function activityProgress(t){
 validateTimeline(t);
 if(t.activity===null)return null;
 const {id,start,end}=t.activity;
 return {id,elapsed:t.minute-start,remaining:end-t.minute,duration:end-start};
}
// A single bounded slice stops at activity completion or a supplied world
// boundary. The caller applies elapsed effects exactly once and owns atomic
// publication of the resulting state. No effect is applied by this module.
export function advanceActivity(t,until,options={}){
 validateTimeline(t);requireValue(t.activity!==null,'NO_ACTIVE_ACTIVITY');
 const {maxStep=5,boundaries=[]}=options;
 requireValue(Array.isArray(boundaries),'INVALID_BOUNDARIES');
 const end=nextStep(t.minute,until,{maxStep,boundaries:[...boundaries,t.activity.end]});
 const completed=end===t.activity.end;
 return {timeline:{minute:end,activity:completed?null:{...t.activity}},
  slice:{id:t.activity.id,from:t.minute,to:end,elapsed:end-t.minute,completed}};
}
// Cancellation consumes no additional time; accrued effects are not undone.
export function cancelActivity(t){
 validateTimeline(t);requireValue(t.activity!==null,'NO_ACTIVE_ACTIVITY');
 return {timeline:{minute:t.minute,activity:null},cancelled:activityProgress(t)};
}

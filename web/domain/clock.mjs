// Canonical minute arithmetic for #32. Pure, independent of the legacy hour
// state. No second mutable clock; callers choose the authoritative timestamp.
export const MINUTES_PER_HOUR=60;
export const MINUTES_PER_DAY=1440;
export const MINUTES_PER_WEEK=10080;
// Preserve the current save horizon (100,000,000 hours).
export const MAX_MINUTE=6_000_000_000;
function requireValue(ok,code){if(!ok)throw Object.assign(new RangeError(code),{code});}
export function validMinute(minute){return Number.isSafeInteger(minute)&&minute>=0&&minute<=MAX_MINUTE;}
function checkMinute(minute){requireValue(validMinute(minute),'INVALID_MINUTE');}
export function hourToMinute(hour){
 requireValue(Number.isSafeInteger(hour)&&hour>=0&&hour<=MAX_MINUTE/MINUTES_PER_HOUR,'INVALID_LEGACY_HOUR');
 return hour*MINUTES_PER_HOUR;
}
export function clockParts(minute){
 checkMinute(minute);
 const day=Math.floor(minute/MINUTES_PER_DAY),minuteOfDay=minute%MINUTES_PER_DAY;
 // Epoch Tuesday 2030-01-01. Monday is index 0, as in routines.mjs.
 return {day,dayIndex:(day+1)%7,weekIndex:Math.floor((minute+MINUTES_PER_DAY)/MINUTES_PER_WEEK),
  hour:Math.floor(minuteOfDay/MINUTES_PER_HOUR),minute:minuteOfDay%MINUTES_PER_HOUR,
  legacyHour:Math.floor(minute/MINUTES_PER_HOUR)};
}
// The epoch is Tuesday, so weekly modulo zero is not Monday.
export function nextRoutineMonday(minute){
 checkMinute(minute);
 const delta=MINUTES_PER_WEEK-(minute+MINUTES_PER_DAY)%MINUTES_PER_WEEK;
 return delta<=MAX_MINUTE-minute?minute+delta:null;
}
export function addMinutes(start,duration){
 checkMinute(start);requireValue(Number.isSafeInteger(duration)&&duration>=0,'INVALID_DURATION');
 requireValue(duration<=MAX_MINUTE-start,'CLOCK_OVERFLOW');return start+duration;
}
// Return the next strict aligned boundary, or null beyond the save horizon.
export function nextBoundary(minute,interval){
 checkMinute(minute);requireValue(Number.isSafeInteger(interval)&&interval>0,'INVALID_INTERVAL');
 const delta=interval-minute%interval;
 return delta>MAX_MINUTE-minute?null:minute+delta;
}
// Select an end-exclusive step without crossing a requested event/activity
// boundary. A boundary equal to now stops immediately; the caller must
// process it before asking for another step. No mutation or event execution.
export function nextStep(start,end,{maxStep=5,boundaries=[]}={}){
 checkMinute(start);checkMinute(end);requireValue(end>=start,'CLOCK_REVERSED');
 requireValue(Number.isSafeInteger(maxStep)&&maxStep>0,'INVALID_STEP');
 requireValue(Array.isArray(boundaries),'INVALID_BOUNDARIES');
 let stop=start+Math.min(maxStep,end-start);
 for(const boundary of boundaries){
  checkMinute(boundary);requireValue(boundary>=start,'STALE_BOUNDARY');
  stop=Math.min(stop,boundary);
 }
 return stop;
}

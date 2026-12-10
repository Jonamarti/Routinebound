// #32 C2: fixed-point minute physiology. One need point = 6,000 units;
// one hundredth of a point/hour = one unit/minute. No per-tick rounding.
import {initialNeeds,needKeys,validNeeds} from './needs.mjs';
import {validMinute,MINUTES_PER_WEEK} from './clock.mjs';
export const NEED_SCALE=6000;
const MAX=100*NEED_SCALE;
const keys=needKeys.filter(k=>k!=='health');
const discrete=new Set(['water','eat','domestic.eat','hygiene']);
const base={energy:0,satiety:-300,hydration:-250,hygiene:-100,stress:0};
const clamp=n=>Math.max(0,Math.min(MAX,n));
function requireValue(ok,code){if(!ok)throw Object.assign(new RangeError(code),{code});}
function hundredths(n){
 requireValue(Number.isFinite(n)&&Math.abs(n)<=100,'INVALID_NEED_EFFECT');
 const value=Math.round(n*100);
 requireValue(Math.abs(n*100-value)<1e-8,'INVALID_NEED_PRECISION');
 return value;
}
export function encodeMinuteNeeds(values=initialNeeds()){
 requireValue(validNeeds(values),'INVALID_NEEDS');
 return Object.fromEntries(needKeys.map(k=>[k,Math.round(values[k]*NEED_SCALE)]));
}
export function validateMinuteNeeds(state){
 requireValue(state&&Object.keys(state).length===needKeys.length&&needKeys.every(k=>
  Object.hasOwn(state,k)&&Number.isSafeInteger(state[k])&&state[k]>=0&&state[k]<=MAX),'INVALID_MINUTE_NEEDS');
 return true;
}
export function readMinuteNeeds(state){
 validateMinuteNeeds(state);
 return Object.fromEntries(needKeys.map(k=>[k,state[k]/NEED_SCALE]));
}
// Existing catalogue amounts are per hour for ongoing activities. Drinking,
// eating and hygiene receive their complete benefit only at completion.
// The application still owns authorization, resources, time and atomic commit.
export function minuteNeedEffects(id,activity){
 requireValue(typeof id==='string'&&id.length>0&&activity&&typeof activity==='object','INVALID_ACTIVITY');
 const continuous={},completion={};
 for(const k of keys){
  const n=hundredths(activity[k]??0);
  continuous[k]=base[k]+(discrete.has(id)?0:n);
  completion[k]=discrete.has(id)?n*60:0;
 }
 return {continuous,completion};
}
// The timeline provides one fresh elapsed slice. It is the caller's
// responsibility to commit the timeline and these effects atomically, never
// replay a committed slice. No clock is stored in this needs component.
export function advanceMinuteNeeds(state,slice,activity,secondaryCompletion=null){
 validateMinuteNeeds(state);
 requireValue(slice&&validMinute(slice.from)&&validMinute(slice.to)&&
  Number.isSafeInteger(slice.elapsed)&&slice.elapsed>=0&&slice.elapsed<=MINUTES_PER_WEEK&&
  slice.to-slice.from===slice.elapsed&&typeof slice.completed==='boolean'&&
  (!slice.completed||slice.elapsed>0),'INVALID_NEED_SLICE');
 const {continuous,completion}=minuteNeedEffects(slice.id,activity);
 // A concurrent drink contributes its discrete effect, never another
 // baseline physiology minute or a second health update.
 requireValue(secondaryCompletion===null||(secondaryCompletion.id==='water'&&slice.elapsed===1),'INVALID_SECONDARY_EFFECT');
 const extra=secondaryCompletion?minuteNeedEffects('water',secondaryCompletion.activity).completion:{};
 const next={...state};
 for(let i=0;i<slice.elapsed;i++){
  const last=slice.completed&&i===slice.elapsed-1;
  for(const k of keys)next[k]=clamp(next[k]+continuous[k]+(last?completion[k]:0)+(extra[k]??0));
  const deficits=['energy','satiety','hydration','hygiene'].filter(k=>next[k]<15*NEED_SCALE).length;
  next.health=clamp(next.health-deficits*40-(next.stress>90*NEED_SCALE?20:0)
   +(deficits===0&&next.stress<70*NEED_SCALE&&slice.id==='sleep'?35:0));
 }
 return next;
}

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
const deficitKeys=['energy','satiety','hydration','hygiene'];
function healthDelta(value,id){
 let deficits=0;
 for(const k of deficitKeys)if(value(k)<15*NEED_SCALE)deficits++;
 return -deficits*40-(value('stress')>90*NEED_SCALE?20:0)
  +(deficits===0&&value('stress')<70*NEED_SCALE&&id==='sleep'?35:0);
}
function applyNeedMinute(next,continuous,completion,extra,id){
 for(const k of keys)next[k]=clamp(next[k]+continuous[k]+(completion[k]??0)+(extra[k]??0));
 next.health=clamp(next.health+healthDelta(k=>next[k],id));
}
// Each continuous need is monotone under a constant rate and clamping.
// Health changes only when one of the six strict threshold predicates
// flips. Find the first changed integer minute by binary search; within
// a segment the health delta is constant and clamping can be applied once.
// The discrete final minute remains separate, including its health effect.
function advanceConstantNeeds(next,rate,id,minutes){
 const at=(k,t)=>clamp(next[k]+rate[k]*t);
 const boundaries=new Set([1,minutes+1]);
 const find=(k,predicate)=>{
  const first=predicate(at(k,1));
  if(predicate(at(k,minutes))===first)return;
  let lo=2,hi=minutes;
  while(lo<hi){
   const mid=Math.floor((lo+hi)/2);
   if(predicate(at(k,mid))===first)lo=mid+1;else hi=mid;
  }
  boundaries.add(lo);
 };
 for(const k of deficitKeys)find(k,v=>v<15*NEED_SCALE);
 find('stress',v=>v>90*NEED_SCALE);
 if(id==='sleep')find('stress',v=>v<70*NEED_SCALE);
 const sorted=[...boundaries].sort((a,b)=>a-b);
 for(let i=0;i<sorted.length-1;i++){
  const from=sorted[i],span=sorted[i+1]-from;
  next.health=clamp(next.health+span*healthDelta(k=>at(k,from),id));
 }
 for(const k of keys)next[k]=at(k,minutes);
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
 // A secondary completion can occur only in a single-minute slice.
 // Keep the ordinary single-minute path and the discrete final minute exact.
 const regular=slice.elapsed-(slice.completed||secondaryCompletion?1:0);
 if(regular>1)advanceConstantNeeds(next,continuous,slice.id,regular);
 else if(regular===1)applyNeedMinute(next,continuous,{}, {},slice.id);
 if(regular<slice.elapsed)applyNeedMinute(next,continuous,slice.completed?completion:{},extra,slice.id);
 return next;
}

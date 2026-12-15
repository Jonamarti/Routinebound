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
// flips. Their thresholds are strictly inside the clamping range, so the
// unclamped integer value has the same predicate as the clamped value.
// Compute the first crossing directly; allocate/sort only on a real flip.
// The discrete final minute remains separate, including its health effect.
function advanceConstantNeeds(next,rate,id,minutes){
 const at=(k,t)=>clamp(next[k]+rate[k]*t);
 let boundaries=null;
 const find=(k,limit)=>{
  const value=next[k],step=rate[k];
  if(step===0||(value+step<limit)===(value+step*minutes<limit))return;
  // All values/rates are bounded integers; all products and divisions
  // here stay well within exact integer arithmetic's safe range.
  const crossing=step>0?Math.ceil((limit-value)/step):Math.floor((value-limit)/(-step))+1;
  (boundaries??=[]).push(crossing);
 };
 for(const k of deficitKeys)find(k,15*NEED_SCALE);
 // Integer x > threshold is the complement of x < threshold + 1.
 find('stress',90*NEED_SCALE+1);
 if(id==='sleep')find('stress',70*NEED_SCALE);
 let from=1;
 if(boundaries){
  boundaries.sort((a,b)=>a-b);
  for(const to of boundaries){
   if(to===from)continue;
   next.health=clamp(next.health+(to-from)*healthDelta(k=>at(k,from),id));
   from=to;
  }
 }
 next.health=clamp(next.health+(minutes+1-from)*healthDelta(k=>at(k,from),id));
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

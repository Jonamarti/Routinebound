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
// Each need and rate is an integer. For an interior cutoff, clamping
// cannot change the truth of value < cutoff. An increasing value first
// reaches the cutoff at ceil((cutoff-value)/rate); a decreasing value
// becomes strictly smaller at floor((value-cutoff)/(-rate))+1.
// With validated needs, rates and at most one week, all intermediates
// are small safe integers. No iteration or approximation is needed.
function thresholdBoundary(boundaries,value,rate,cutoff,minutes){
 if(rate===0)return;
 const first=value+rate,last=value+rate*minutes;
 if((first<cutoff)===(last<cutoff))return;
 const minute=rate>0?Math.ceil((cutoff-value)/rate):Math.floor((value-cutoff)/(-rate))+1;
 boundaries.push(minute);
}
// Health changes only when a threshold predicate flips. Within a segment
// the health delta is constant; clamp health separately at every crossing,
// including any reversal. The discrete completion minute remains separate.
function advanceConstantNeeds(next,rate,id,minutes){
 const at=(k,t)=>clamp(next[k]+rate[k]*t);
 const boundaries=[1,minutes+1];
 for(const k of deficitKeys)thresholdBoundary(boundaries,next[k],rate[k],15*NEED_SCALE,minutes);
 // Integer stress > 90 points is the complement of stress < 540001.
 thresholdBoundary(boundaries,next.stress,rate.stress,90*NEED_SCALE+1,minutes);
 if(id==='sleep')thresholdBoundary(boundaries,next.stress,rate.stress,70*NEED_SCALE,minutes);
 if(boundaries.length>2)boundaries.sort((a,b)=>a-b);
 for(let i=0;i<boundaries.length-1;i++){
  const from=boundaries[i],span=boundaries[i+1]-from;
  // Simultaneous crossings produce a zero-length segment, not a tick.
  if(span>0)next.health=clamp(next.health+span*healthDelta(k=>at(k,from),id));
 }
 for(const k of keys)next[k]=at(k,minutes);
}
// Reusable pre-completion physiology projection for compact learning.
// The anchor and effects are private copies of validated ordinary needs
// and scalar rates. Every query starts at that same anchor: no cumulative
// rounding, no second clock, completion effect, drink or published state.
// The caller owns validation of its absolute activity/time boundaries.
export function createContinuousNeedsProjection(state,id,activity){
 validateMinuteNeeds(state);
 const {continuous}=minuteNeedEffects(id,activity),anchor={...state};
 return elapsed=>{
  requireValue(Number.isSafeInteger(elapsed)&&elapsed>=0&&elapsed<=MINUTES_PER_WEEK,'INVALID_NEED_SLICE');
  const next={...anchor};
  if(elapsed>1)advanceConstantNeeds(next,continuous,id,elapsed);
  else if(elapsed===1)applyNeedMinute(next,continuous,{}, {},id);
  return next;
 };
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

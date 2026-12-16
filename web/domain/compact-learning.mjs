// #38 H3b: explicit approximate learning for compact independent NPCs.
// Integer physiology and attention schedule remain the source of exposure.
// Constant-time idle decay integrates the same minute rates geometrically;
// full-attention practice uses bounded 10-minute quadrature. Sparse
// attention retains the minute recurrence, not fabricated practice.
// No social encounters, discovery events or progression thresholds here.
import {validMinute,MAX_MINUTE,MINUTES_PER_WEEK} from './clock.mjs';
import {advanceMinuteNeeds,readMinuteNeeds,validateMinuteNeeds,createContinuousNeedsProjection} from './minute-needs.mjs';
import {learningQuality} from './needs.mjs';
import {skillKeys,learn,validateMinuteLearning,advanceLearningMinute} from './learning.mjs';
import {minuteAttention} from './secondary-actions.mjs';

export const compactLearningRules=Object.freeze({version:1,maxPracticeBlock:10});
const check=(ok,code)=>{if(!ok)throw Object.assign(new RangeError(code),{code});};
const clamp=n=>Math.max(0,Math.min(100,n));
const copy=s=>({skills:{...s.skills},memory:{...s.memory},idle:{...s.idle}});
const geomDenominator=-Math.expm1(-1/4320);
function idleSkill(next,k,minutes){
 if(!minutes)return;
 const idle=next.idle[k],value=next.skills[k],floor=Math.min(value,next.memory[k]*.25);
 const unsaturated=Math.min(minutes,MAX_MINUTE-idle);
 // Idle increments after each decay. After the cap it stays fixed.
 const geometric=Math.exp(-idle/4320)*(-Math.expm1(-unsaturated/4320))/geomDenominator+
  (minutes-unsaturated)*Math.exp(-MAX_MINUTE/4320);
 const exponent=-(.00006*minutes+.0009*geometric)/60;
 next.skills[k]=clamp(floor+(value-floor)*Math.exp(exponent));
 next.idle[k]=Math.min(MAX_MINUTE,idle+minutes);
}
function idleLearningValidated(state,minutes){
 const next=copy(state);
 for(const k of skillKeys)idleSkill(next,k,minutes);
 return next;
}
export function advanceReducedIdleLearning(state,minutes){
 validateMinuteLearning(state);
 check(Number.isSafeInteger(minutes)&&minutes>=0&&minutes<=MINUTES_PER_WEEK,'INVALID_REDUCED_LEARNING_SPAN');
 return idleLearningValidated(state,minutes);
}
export function advanceReducedLearningSpan(state,needs,activity,descriptor,from,to){
 validateMinuteLearning(state);validateMinuteNeeds(needs);
 check(validMinute(from)&&validMinute(to)&&to>=from&&to-from<=MINUTES_PER_WEEK&&
  activity&&activity.start<=from&&to<=activity.end&&!activity.secondary&&
  Number.isSafeInteger(activity.practicePercent)&&activity.practicePercent>=0&&activity.practicePercent<=100,
  'INVALID_REDUCED_LEARNING_SPAN');
 const skill=descriptor.skill??null,minutes=to-from,p=activity.practicePercent;
 check(skill===null||skillKeys.includes(skill),'INVALID_REDUCED_SKILL');
 const metrics={blocks:0,exactPracticeMinutes:0,practicedMinutes:0};
 if(!minutes||skill===null||p===0)return {learning:idleLearningValidated(state,minutes),metrics};
 // All quality samples refer to the pre-minute physiology. A discrete
 // completion or one-minute automatic drink occurs after that sample.
 const quality=n=>learningQuality(readMinuteNeeds(n));
 if(p!==100){
  let next=copy(state),physiology=needs;
  for(let t=from;t<to;t++){
   const practice=minuteAttention(activity,t).primary;
   next=advanceLearningMinute(next,practice?skill:null,practice?quality(physiology):0);
   if(practice)metrics.practicedMinutes++;
   metrics.exactPracticeMinutes++;
   if(t+1<to)physiology=advanceMinuteNeeds(physiology,{id:activity.id,from:t,to:t+1,elapsed:1,completed:false},descriptor);
  }
  return {learning:next,metrics};
 }
 const next=copy(state);
 for(const k of skillKeys)if(k!==skill)idleSkill(next,k,minutes);
 // All samples use the same validated anchor and continuous descriptor.
 // Build lazily: a one-minute practice previously never read need rates.
 let project=null;
 const qualityAt=t=>quality(t===from?needs:
  (project??=createContinuousNeedsProjection(needs,activity.id,descriptor))(t-from));
 // Integrate over the actual executed interval only; absolute block
 // alignment reduces differences when an observation splits a command.
 // Freezing the memory multiplier within a block and trapezoidal
 // quality quadrature are approximations, verified by separate replay.
 for(let t=from;t<to;){
  const n=Math.min(to-t,compactLearningRules.maxPracticeBlock-t%compactLearningRules.maxPracticeBlock);
  const a=qualityAt(t),b=n===1?a:qualityAt(t+n-1),q=(a+b)/2;
  next.skills[skill]=learn(next.skills[skill],q*(1+next.memory[skill]/200)*n/60);
  next.memory[skill]=Math.max(next.memory[skill],next.skills[skill]);
  next.idle[skill]=0;metrics.blocks++;metrics.practicedMinutes+=n;t+=n;
 }
 validateMinuteLearning(next);return {learning:next,metrics};
}

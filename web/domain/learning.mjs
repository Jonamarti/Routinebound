const clamp=v=>Math.max(0,Math.min(100,v));
export const skillKeys=Object.freeze(['coding','judo','social']);
export function learn(s,h=1){return clamp(s+(100-s)*(1-Math.exp(-.012*h)))}
export function decay(s,m,idle=0){const floor=Math.min(s,m*.25);const rate=.00006+.0009*Math.exp(-idle/72);return clamp(floor+(s-floor)*Math.exp(-rate))}
export function updateLearning(s,skill,quality){for(const k of skillKeys){if(skill===k){s.skills[k]=learn(s.skills[k],quality*(1+s.memory[k]/200));s.memory[k]=Math.max(s.memory[k],s.skills[k]);s.idle[k]=0}else{s.skills[k]=decay(s.skills[k],s.memory[k],s.idle[k]);s.idle[k]++}}}
export function rewardLearning(s,k,hours){s.skills[k]=learn(s.skills[k],hours);s.memory[k]=Math.max(s.memory[k],s.skills[k]);s.idle[k]=0}

// Minute-native learning: idle is measured in minutes, quality in [0,1].
// The existing recurrence is exactly stationary at or below the memory
// floor: min(value,memoryFloor) is value, and the difference is zero.
// Clamp once to preserve the original positive-zero normalization.
function decayMinuteSkill(value,memoryFloor,idle){
 if(value<=memoryFloor)return clamp(value);
 const rate=.00006+.0009*Math.exp(-idle/4320);
 return clamp(memoryFloor+(value-memoryFloor)*Math.exp(-rate/60));
}
// The application calls this once for each elapsed minute, with the actual
// skill practised (or null for a minute without practice).
export function validateMinuteLearning(s){
 const bounded=n=>Number.isFinite(n)&&n>=0&&n<=100;
 if(!s||!skillKeys.every(k=>bounded(s.skills?.[k])&&bounded(s.memory?.[k])&&
   s.memory[k]>=s.skills[k]&&Number.isSafeInteger(s.idle?.[k])&&s.idle[k]>=0&&s.idle[k]<=6_000_000_000))
   throw Object.assign(new Error('INVALID_MINUTE_LEARNING'),{code:'INVALID_MINUTE_LEARNING'});
 return true;
}
export function advanceLearningMinute(s,skill,quality){
 validateMinuteLearning(s);
 if((skill!==null&&!skillKeys.includes(skill))||!Number.isFinite(quality)||quality<0||quality>1)
  throw Object.assign(new Error('INVALID_PRACTICE'),{code:'INVALID_PRACTICE'});
 const next={skills:{...s.skills},memory:{...s.memory},idle:{...s.idle}};
 for(const k of skillKeys){
  if(skill===k&&quality>0){
   next.skills[k]=learn(s.skills[k],quality*(1+s.memory[k]/200)/60);
   next.memory[k]=Math.max(s.memory[k],next.skills[k]);next.idle[k]=0;
  }else{
   next.skills[k]=decayMinuteSkill(s.skills[k],s.memory[k]*.25,s.idle[k]);
   next.idle[k]=Math.min(6_000_000_000,s.idle[k]+1);
  }
 }
 return next;
}

// Exact idle-span kernel: preserve the original floating-point recurrence
// and minute saturation. No closed-form approximation of skill decay.
// Each skill is independent in the absence of practice or events.
export function advanceIdleLearningMinutes(s,minutes){
 validateMinuteLearning(s);
 if(!Number.isSafeInteger(minutes)||minutes<0||minutes>10080)
  throw Object.assign(new Error('INVALID_PRACTICE'),{code:'INVALID_PRACTICE'});
 const next={skills:{...s.skills},memory:{...s.memory},idle:{...s.idle}};
 for(const k of skillKeys){
  let value=s.skills[k],idle=s.idle[k];
  const memoryFloor=s.memory[k]*.25;
  let remaining=minutes;
  // Above the floor, preserve each original floating-point operation in
  // order. Once stationary, every further minute only increments idle.
  // Never extrapolate the non-stationary recurrence or round its values.
  while(remaining>0&&value>memoryFloor){
   value=decayMinuteSkill(value,memoryFloor,idle);
   idle=Math.min(6_000_000_000,idle+1);
   remaining--;
  }
  if(remaining>0){
   value=clamp(value);
   idle=Math.min(6_000_000_000,idle+remaining);
  }
  next.skills[k]=value;next.idle[k]=idle;
 }
 return next;
}

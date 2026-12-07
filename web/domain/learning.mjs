const clamp=v=>Math.max(0,Math.min(100,v));
export const skillKeys=Object.freeze(['coding','judo','social']);
export function learn(s,h=1){return clamp(s+(100-s)*(1-Math.exp(-.012*h)))}
export function decay(s,m,idle=0){const floor=Math.min(s,m*.25);const rate=.00006+.0009*Math.exp(-idle/72);return clamp(floor+(s-floor)*Math.exp(-rate))}
export function updateLearning(s,skill,quality){for(const k of skillKeys){if(skill===k){s.skills[k]=learn(s.skills[k],quality*(1+s.memory[k]/200));s.memory[k]=Math.max(s.memory[k],s.skills[k]);s.idle[k]=0}else{s.skills[k]=decay(s.skills[k],s.memory[k],s.idle[k]);s.idle[k]++}}}
export function rewardLearning(s,k,hours){s.skills[k]=learn(s.skills[k],hours);s.memory[k]=Math.max(s.memory[k],s.skills[k]);s.idle[k]=0}

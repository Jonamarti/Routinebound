// #38 K2: choose the next exact actor horizon within the world slice.
// No persisted queue or extra clock; completing a horizon either commits
// the active interval or returns to the ordinary minute loop/planner.
import {nextBoundary,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {minuteNeedEffects} from '../domain/minute-needs.mjs';
import {secondaryAvailable,automaticHydrationThreshold} from '../domain/secondary-actions.mjs';

export function exactActorHorizon(actor,activity,until,{automaticHydration=false,remote=false}={}){
 const primary=actor.timeline.activity,from=actor.timeline.minute;
 if(!primary||primary.secondary||activity.skill||(activity.costCents??'0')!=='0')return null;
 let kind;
 if((primary.id==='sleep'||primary.id==='rest')&&primary.practicePercent===0&&!activity.incomeCents)kind='idle';
 else if(remote&&actor.food===null){
  // Current distant actors are individual pedestrian NPCs. Do not extend
  // this whitelist to vehicles, purchases, eating, skill or social activity.
  if(primary.id==='travel'&&primary.route?.mode==='walk'&&primary.practicePercent===0&&!activity.incomeCents)kind='walk';
  else if(primary.id==='hygiene'&&primary.practicePercent===0&&!activity.incomeCents)kind='hygiene';
  else if(primary.id==='work'&&activity.incomeCents)kind='paid';
 }
 if(!kind)return null;
 let to=Math.min(until,primary.end,nextBoundary(from,MINUTES_PER_DAY)??until);
 if(automaticHydration&&secondaryAvailable(actor,'water')){
  if(actor.needs.hydration<automaticHydrationThreshold)return null;
  const rate=minuteNeedEffects(primary.id,activity).continuous.hydration;
  if(rate<0){
   // The crossing minute may finish; the following minute must perform
   // the actual automatic drink using the ordinary transaction.
   const safe=Math.floor((actor.needs.hydration-automaticHydrationThreshold)/(-rate))+1;
   to=Math.min(to,from+safe);
  }
 }
 return to-from>1?{kind,from,to}:null;
}

// #38 C / #39 C: player-consented NPC initiative at shared clock boundaries.
// No invitations are created by rendering, inspection or wall-clock time.
import {validMinute,MINUTES_PER_DAY,nextBoundary} from '../domain/clock.mjs';
import {projectRelationship,relationshipKey} from '../domain/relationships.mjs';
import {readMinuteNeeds} from '../domain/minute-needs.mjs';
import {planMinuteRoutine,minutePlannedAt} from '../domain/minute-routines.mjs';
import {planFoodProvision} from '../domain/minute-food-plan.mjs';
import {planFuelProvision} from '../domain/minute-fuel-plan.mjs';
import {preparedPortionsAt} from '../domain/minute-food.mjs';
import {populationIds} from './minute-population.mjs';
import {encounterAvailability} from './minute-encounters.mjs';
export const initiativeRules=Object.freeze({
 interval:15,cooldown:MINUTES_PER_DAY,globalCooldown:60,minimumCloseness:2500,
 familyContactGap:720,friendContactGap:MINUTES_PER_DAY,preferredDuration:10
});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const free=id=>id==='rest'||id==='social';
export function configureInitiative(state,enabled){
 check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');
 check(typeof enabled==='boolean','INVALID_INITIATIVE');
 check(!state.event,'EVENT_PENDING');check(!state.encounters?.active,'ENCOUNTER_BUSY');
 check(!state.initiative?.pending,'INVITATION_PENDING');
 return {...(state.initiative??{version:1,startedAt:state.timeline.minute,lastOffered:{},pending:null}),enabled};
}
export function nextInitiativeBoundary(minute){
 return nextBoundary(minute,initiativeRules.interval);
}
function availableWindow(state,id,catalog,durations){
 if(state.event||state.encounters?.active)return 0;
 const a=state.timeline.activity;
 if(a&&!free(a.id))return 0;
 const planned=minutePlannedAt(state.week,state.timeline.minute);
 // An invitation must not substitute a protected scheduled duty, even
 // when the player happens to be idle at an activity boundary.
 if(!free(planned))return 0;
 const needs=readMinuteNeeds(state.needs);
 if(needs.energy<12||needs.hydration<30||needs.satiety<25||needs.hygiene<20)return 0;
 const q=encounterAvailability(state,id,catalog,durations);
 if(q.code!=='OK')return 0;
 const idle={...state,timeline:{minute:state.timeline.minute,activity:null}};
 const decision=planFoodProvision(idle,catalog,durations)??planFuelProvision(idle,catalog,durations)??
  planMinuteRoutine(idle,catalog,durations,state.food?{canEat:()=>preparedPortionsAt(state.food,state.timeline.minute+durations.eat)>0}:{});
 if(!free(decision.id))return 0;
 const window=Math.min(q.availableMinutes,decision.duration);
 return window>=initiativeRules.preferredDuration?initiativeRules.preferredDuration:window>=5?5:0;
}
function motivation(state,id){
 const edge=state.relationships?.edges[relationshipKey(id,'p')],now=state.timeline.minute;
 if(!edge||projectRelationship(edge,now).closeness<initiativeRules.minimumCloseness)return null;
 const last=state.encounters?.history[id]?.lastMinute;
 const gap=edge.kind==='family'?initiativeRules.familyContactGap:initiativeRules.friendContactGap;
 if(last!==undefined&&now-last<gap)return null;
 // Unknown pre-activation contact is not fabricated; an existing bond
 // may make its first request as soon as both parties are free.
 return last===undefined?1:Math.min(10,(now-last)/gap);
}
export function proposeInvitation(state,catalog,durations){
 const p=state.initiative,now=state.timeline.minute;
 if(!p?.enabled||p.pending||now<=p.startedAt||now%initiativeRules.interval!==0)return null;
 if(Object.values(p.lastOffered).some(last=>now-last<initiativeRules.globalCooldown))return null;
 const candidates=[];
 for(const id of populationIds){
  const last=p.lastOffered[id];
  if(last!==undefined&&now-last<initiativeRules.cooldown)continue;
  const priority=motivation(state,id);
  if(priority===null)continue;
  const duration=availableWindow(state,id,catalog,durations);
  if(duration)candidates.push({id,duration,priority});
 }
 // Stable tie-break, no random draw depending on simulation chunk size.
 candidates.sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id,'en'));
 const c=candidates[0];
 return c?{npcId:c.id,minute:now,duration:c.duration,place:state.place}:null;
}
export function recordInvitation(policy,offer){
 return {...policy,lastOffered:{...policy.lastOffered,[offer.npcId]:offer.minute},pending:{...offer}};
}
export function validateInitiative(state,catalog,durations){
 if(!Object.hasOwn(state,'initiative'))return true;
 const p=state.initiative,now=state.timeline.minute;
 check(state.population&&state.relationships&&p&&Object.keys(p).length===5&&p.version===1&&typeof p.enabled==='boolean'&&
  validMinute(p.startedAt)&&p.startedAt<=now&&p.startedAt>=state.relationships.startedAt&&p.lastOffered&&
  typeof p.lastOffered==='object'&&!Array.isArray(p.lastOffered)&&Object.hasOwn(p,'pending'),'INVALID_INITIATIVE');
 for(const [id,m] of Object.entries(p.lastOffered)){
  check(populationIds.includes(id)&&validMinute(m)&&m>p.startedAt&&m<=now&&m%initiativeRules.interval===0,'INVALID_INITIATIVE');
 }
 if(p.pending!==null){
  const a=p.pending;
  check(p.enabled&&a&&Object.keys(a).length===4&&populationIds.includes(a.npcId)&&a.minute===now&&
   p.lastOffered[a.npcId]===now&&a.place===state.place&&a.place!==null&&
   (a.duration===5||a.duration===10)&&!state.event&&!state.encounters?.active,'INVALID_INVITATION');
  check(motivation(state,a.npcId)!==null&&availableWindow(state,a.npcId,catalog,durations)===a.duration,'INVALID_INVITATION');
 }
 return true;
}

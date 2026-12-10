// #38 D / #39 D: autonomous shared leisure between actual NPCs.
// The initial two NPCs have no known bond until their first real encounter.
import {world} from '../world.mjs';
import {validMinute,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {minutePlannedAt} from '../domain/minute-routines.mjs';
import {autonomousLeisureWindow} from './minute-encounters.mjs';
import {npcActor,populationIds,replaceNpcActor} from './minute-population.mjs';
import {initiativeRules} from './social-initiative.mjs';
export const npcSocialRules=Object.freeze({interval:initiativeRules.interval,cooldown:MINUTES_PER_DAY,preferredDuration:10,minimumDuration:5});
const participants=Object.freeze(['m','f']);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const correctPair=ids=>Array.isArray(ids)&&ids.length===participants.length&&participants.every((id,i)=>ids[i]===id&&populationIds.includes(id));
const validSharedPlace=place=>place!==null&&world.places.some(p=>p.id===place)&&
 (place!=='home'||world.npcs.find(n=>n.id===participants[0]).home===world.npcs.find(n=>n.id===participants[1]).home);
const validDuration=n=>n===npcSocialRules.minimumDuration||n===npcSocialRules.preferredDuration;
export function configureNpcSocial(state,enabled){
 check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');
 check(typeof enabled==='boolean','INVALID_NPC_SOCIAL');
 check(!state.event,'EVENT_PENDING');
 // Disabling new meetings does not interrupt an already committed meeting.
 return {...(state.npcSocial??{version:1,startedAt:state.timeline.minute,active:null,history:null}),enabled};
}
export function proposeNpcEncounter(state,catalog,durations){
 const p=state.npcSocial,now=state.timeline.minute;
 if(!p?.enabled||p.active||state.event||state.initiative?.pending||state.encounters?.active||
  now<=p.startedAt||now%npcSocialRules.interval!==0)return null;
 if(p.history&&now-p.history.lastMinute<npcSocialRules.cooldown)return null;
 const actors=participants.map(id=>npcActor(state,id)),place=actors[0].place;
 if(!validSharedPlace(place)||actors.some(a=>a.place!==place))return null;
 // At least one person has actually scheduled social time. Do not treat
 // every shared idle minute as a compulsory social obligation.
 if(!actors.some(a=>minutePlannedAt(a.week,now)==='social'))return null;
 const available=Math.min(...actors.map(a=>autonomousLeisureWindow(a,catalog,durations)));
 const duration=available>=npcSocialRules.preferredDuration?npcSocialRules.preferredDuration:
  available>=npcSocialRules.minimumDuration?npcSocialRules.minimumDuration:0;
 return duration?{participants:[...participants],start:now,end:now+duration,place}:null;
}
export function reserveNpcEncounter(state,session,executeActor){
 let population=state.population;
 for(const id of session.participants){
  let actor=npcActor(state,id);
  if(actor.timeline.activity){
   const cancelled=executeActor(actor,{type:'activity.cancel'});
   check(cancelled.ok,cancelled.code);actor=cancelled.state;
  }
  const started=executeActor(actor,{type:'activity.start',id:'conversation',duration:session.end-session.start});
  check(started.ok,started.code);population=replaceNpcActor(population,id,started.state);
 }
 return {...state,population,npcSocial:{...state.npcSocial,active:{...session}}};
}
export function completeNpcEncounter(policy){
 const a=policy.active,prior=policy.history,minutes=a.end-a.start;
 check(validDuration(minutes),'INVALID_NPC_ENCOUNTER');
 return {...policy,active:null,history:{sessions:(prior?.sessions??0)+1,minutes:(prior?.minutes??0)+minutes,
  firstMinute:prior?.firstMinute??a.start,lastMinute:a.end}};
}
export function validateNpcSocial(state){
 if(!Object.hasOwn(state,'npcSocial'))return true;
 const p=state.npcSocial,now=state.timeline.minute;
 check(state.population&&state.relationships&&p&&Object.keys(p).length===5&&p.version===1&&typeof p.enabled==='boolean'&&
  validMinute(p.startedAt)&&p.startedAt>=state.relationships.startedAt&&p.startedAt<=now&&
  Object.hasOwn(p,'active')&&Object.hasOwn(p,'history'),'INVALID_NPC_SOCIAL');
 const h=p.history;
 if(h!==null){
  check(h&&Object.keys(h).length===4&&Number.isSafeInteger(h.sessions)&&h.sessions>0&&Number.isSafeInteger(h.minutes)&&
   h.minutes>=h.sessions*npcSocialRules.minimumDuration&&h.minutes<=h.sessions*npcSocialRules.preferredDuration&&
   h.minutes%npcSocialRules.minimumDuration===0&&validMinute(h.firstMinute)&&validMinute(h.lastMinute)&&
   h.firstMinute>p.startedAt&&h.firstMinute%npcSocialRules.interval===0&&h.lastMinute<=now&&
   h.lastMinute-h.firstMinute>=h.minutes+(h.sessions-1)*npcSocialRules.cooldown,'INVALID_NPC_SOCIAL_HISTORY');
 }
 const a=p.active;
 if(a!==null){
  check(a&&Object.keys(a).length===4&&correctPair(a.participants)&&validMinute(a.start)&&validMinute(a.end)&&
   validDuration(a.end-a.start)&&a.start>p.startedAt&&a.start%npcSocialRules.interval===0&&a.start<=now&&now<a.end&&
   validSharedPlace(a.place)&&(!h||a.start-h.lastMinute>=npcSocialRules.cooldown)&&!a.participants.includes(state.encounters?.active?.npcId)&&
   !a.participants.includes(state.initiative?.pending?.npcId),'INVALID_NPC_ENCOUNTER');
  for(const id of participants){
   const npc=npcActor(state,id),activity=npc.timeline.activity;
   check(npc.place===a.place&&activity?.id==='conversation'&&activity.start===a.start&&activity.end===a.end&&
    !activity.secondary,'INVALID_NPC_ENCOUNTER');
  }
 }
 return true;
}

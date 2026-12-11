// #38 B / #39 A: a shared, exclusive, face-to-face activity.
// Authorization is read-only. The world transaction commits both actors.
import {clockParts,validMinute,MAX_MINUTE} from '../domain/clock.mjs';
import {planMinuteRoutine,minutePlannedAt} from '../domain/minute-routines.mjs';
import {requiredActivityPlace} from '../domain/district.mjs';
import {planWalking,currentWalkingPosition} from '../domain/walking.mjs';
import {readMinuteNeeds} from '../domain/minute-needs.mjs';
import {localNpcContact} from './npc-perception.mjs';
import {isStranger} from '../domain/npc-identities.mjs';
import {npcSocialSessions} from '../domain/npc-social-state.mjs';
import {activePopulationIds,npcActor,npcActivationMinute} from './minute-population.mjs';
import {secondaryAvailable} from '../domain/secondary-actions.mjs';
export const conversationDurations=Object.freeze([5,10,15]);
export const conversationActivity=Object.freeze({label:'Conversar',place:null,energy:-2,stress:-5,skill:'social'});
const free=id=>id==='rest'||id==='social';
const protectedSlot=id=>['work','sleep','study','train'].includes(id);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const availableActor=a=>!a.timeline.activity||free(a.timeline.activity.id);
const fresh=()=>({active:null,history:{}});
export const encounterState=s=>s.encounters??fresh();

function timeWindow(actor,catalog){
 const minute=actor.timeline.minute,p=clockParts(minute),left=60-p.minute,nextMinute=minute+left;
 let window=Math.min(left,MAX_MINUTE-minute,conversationDurations.at(-1));
 // The current public encounter is stationary. Be conservative about the
 // next scheduled duty by reserving the physical walking time.
 if(nextMinute<=MAX_MINUTE){
  const next=minutePlannedAt(actor.week,nextMinute);
  const place=protectedSlot(next)?requiredActivityPlace(actor,next,catalog[next]):null;
  if(place&&actor.place!==place)window=Math.min(window,left-planWalking(currentWalkingPosition(actor),place).duration);
 }
 return Math.max(0,window);
}
// Both autonomous participants must independently have leisure available.
// Reuse the same protected-departure and routine decisions as player contact.
export function autonomousLeisureWindow(actor,catalog,durations){
 if(actor.place===null||actor.event||actor.timeline.activity?.secondary||!availableActor(actor))return 0;
 if(!free(minutePlannedAt(actor.week,actor.timeline.minute)))return 0;
 const needs=readMinuteNeeds(actor.needs);
 if(needs.energy<12||needs.hydration<30||needs.satiety<25||needs.hygiene<20)return 0;
 const idle={...actor,timeline:{minute:actor.timeline.minute,activity:null}};
 const decision=planMinuteRoutine(idle,catalog,durations);
 return free(decision.id)?Math.min(timeWindow(actor,catalog),decision.duration):0;
}
export function encounterAvailability(s,npcId,catalog,durations){
 const denied=code=>({availableMinutes:0,code});
 if(!s.population)return denied('POPULATION_DISABLED');
 if(!activePopulationIds(s.population).includes(npcId))return denied('UNKNOWN_NPC');
 if(s.event)return denied('EVENT_PENDING');
 if(encounterState(s).active)return denied('ENCOUNTER_BUSY');
 const local=localNpcContact(s,npcId);
 if(!local)return denied('NPC_NOT_NEARBY');
 // This cut cannot stop somebody in motion or converse from inside a vehicle.
 if(local.context!=='place'||s.place===null)return denied('NPC_IN_TRANSIT');
 const npc=npcActor(s,npcId);
 if(s.timeline.activity?.secondary||npc.timeline.activity?.secondary)return denied('SECONDARY_BUSY');
 if(!availableActor(s))return denied('ACTIVITY_BUSY');
 if(!availableActor(npc))return denied('NPC_BUSY');
 if(protectedSlot(minutePlannedAt(npc.week,s.timeline.minute)))return denied('NPC_BUSY');
 const needs=readMinuteNeeds(npc.needs);
 if(needs.energy<12||needs.hydration<30||needs.satiety<25||needs.hygiene<20)return denied('NPC_BUSY');
 // An idle NPC is not necessarily free: ask the same routine planner
 // without mutating its state. Pending meals, travel, study etc. take priority.
 const idleNpc={...npc,timeline:{minute:s.timeline.minute,activity:null}};
 const decision=planMinuteRoutine(idleNpc,catalog,durations);
 if(!free(decision.id))return denied('NPC_BUSY');
 const window=Math.min(timeWindow(s,catalog),timeWindow(npc,catalog),decision.duration);
 return window>=conversationDurations[0]?{availableMinutes:window,code:'OK'}:denied('NPC_NO_TIME');
}
export function quoteEncounter(s,npcId,duration,catalog,durations){
 check(conversationDurations.includes(duration),'INVALID_ENCOUNTER_DURATION');
 const q=encounterAvailability(s,npcId,catalog,durations);
 check(q.code==='OK',q.code);
 check(duration<=q.availableMinutes,'NPC_NO_TIME');
 return {npcId,start:s.timeline.minute,end:s.timeline.minute+duration,place:s.place};
}
export function secondaryEncounterAvailability(s,npcId){
 const denied=code=>({availableMinutes:0,code});
 if(!s.population)return denied('POPULATION_DISABLED');
 if(!activePopulationIds(s.population).includes(npcId))return denied('UNKNOWN_NPC');
 if(s.event)return denied('EVENT_PENDING');
 if(encounterState(s).active)return denied('ENCOUNTER_BUSY');
 const local=localNpcContact(s,npcId);
 if(!local)return denied('NPC_NOT_NEARBY');
 if(local.context!=='place'||s.place===null)return denied('NPC_IN_TRANSIT');
 const npc=npcActor(s,npcId);
 if(!secondaryAvailable(s,'conversation'))return denied('SECONDARY_INCOMPATIBLE');
 if(!secondaryAvailable(npc,'conversation'))return denied('NPC_BUSY');
 const needs=readMinuteNeeds(npc.needs);
 if(needs.energy<12||needs.hydration<30||needs.satiety<25||needs.hygiene<20)return denied('NPC_BUSY');
 const window=Math.min(s.timeline.activity.end,npc.timeline.activity.end)-s.timeline.minute;
 return window>=5?{availableMinutes:Math.min(15,window),code:'OK'}:denied('NPC_NO_TIME');
}
export function quoteSecondaryEncounter(s,npcId,duration){
 check(conversationDurations.includes(duration),'INVALID_ENCOUNTER_DURATION');
 const q=secondaryEncounterAvailability(s,npcId);
 check(q.code==='OK',q.code);check(duration<=q.availableMinutes,'NPC_NO_TIME');
 return {npcId,start:s.timeline.minute,end:s.timeline.minute+duration,place:s.place,mode:'secondary'};
}
export function openEncounter(s,session){
 return {...encounterState(s),active:{...session}};
}
export function closeEncounter(encounters,minute){
 const a=encounters.active;
 check(a&&validMinute(minute)&&minute>=a.start&&minute<=a.end,'INVALID_ENCOUNTER');
 const minutes=minute-a.start,history={...encounters.history};
 if(minutes){
  const prior=history[a.npcId]??{sessions:0,minutes:0,lastMinute:null};
  history[a.npcId]={sessions:prior.sessions+1,minutes:prior.minutes+minutes,lastMinute:minute};
 }
 return {active:null,history};
}
export function validateEncounters(s){
 const e=encounterState(s),minute=s.timeline.minute,a=e?.active;
 check(e&&Object.keys(e).length===2&&Object.hasOwn(e,'active')&&e.history&&
  typeof e.history==='object'&&!Array.isArray(e.history),'INVALID_ENCOUNTER');
 if(Object.hasOwn(s,'encounters'))check(s.population&&s.encounters&&typeof s.encounters==='object'&&(a===null||typeof a==='object'),'INVALID_ENCOUNTER');
 for(const [id,h] of Object.entries(e.history)){
  check(activePopulationIds(s.population).includes(id)&&h&&Object.keys(h).length===3&&
   Number.isSafeInteger(h.sessions)&&h.sessions>0&&Number.isSafeInteger(h.minutes)&&h.minutes>=h.sessions&&
   validMinute(h.lastMinute)&&h.lastMinute>=h.minutes&&h.lastMinute<=minute&&
   (!isStranger(id)||h.lastMinute-h.minutes>=npcActivationMinute(s.population,id)),'INVALID_ENCOUNTER_HISTORY');
 }
 check(Object.values(e.history).reduce((n,h)=>n+h.minutes,0)<=minute,'INVALID_ENCOUNTER_HISTORY');
 const secondary=a?.mode==='secondary';
 const playerConversation=secondary?s.timeline.activity?.secondary:s.timeline.activity;
 const conversational=s.timeline.activity?.id==='conversation'||s.timeline.activity?.secondary?.id==='conversation';
 check(conversational===!!a,'INVALID_ENCOUNTER');
 if(a){
  check(Object.keys(a).length===(secondary?5:4)&&(!Object.hasOwn(a,'mode')||secondary)&&activePopulationIds(s.population).includes(a.npcId)&&validMinute(a.start)&&validMinute(a.end)&&
   conversationDurations.includes(a.end-a.start)&&a.start<=minute&&minute<a.end&&a.place!==null&&
   (!isStranger(a.npcId)||a.start>=npcActivationMinute(s.population,a.npcId))&&
   s.place===a.place&&(secondary||!s.event)&&playerConversation?.id==='conversation'&&playerConversation.start===a.start&&playerConversation.end===a.end&&
   Object.values(e.history).every(h=>h.lastMinute<=a.start),'INVALID_ENCOUNTER');
  check(localNpcContact(s,a.npcId)?.context==='place','INVALID_ENCOUNTER_LOCATION');
 }
 const npcOwners=new Map();
 for(const session of npcSocialSessions(s.npcSocial))for(const id of session.participants){
  check(!npcOwners.has(id),'INVALID_NPC_ENCOUNTER');npcOwners.set(id,session);
 }
 for(const id of activePopulationIds(s.population)){
  const npc=npcActor(s,id),activity=npc?.timeline.activity;
  const playerParticipating=!!a&&a.npcId===id;
  const npcSession=npcOwners.get(id);
  const npcParticipating=!!npcSession;
  check(!(playerParticipating&&npcParticipating),'INVALID_ENCOUNTER');
  const conversational=activity?.id==='conversation'||activity?.secondary?.id==='conversation';
  check(conversational===(playerParticipating||npcParticipating),'INVALID_ENCOUNTER');
  if(playerParticipating){const talk=secondary?activity?.secondary:activity;check(talk?.id==='conversation'&&talk.start===a.start&&talk.end===a.end&&npc.place===a.place,'INVALID_ENCOUNTER');}
  if(npcParticipating)check(activity?.id==='conversation'&&activity.start===npcSession.start&&activity.end===npcSession.end&&npc.place===npcSession.place,'INVALID_NPC_ENCOUNTER');
 }
 return true;
}

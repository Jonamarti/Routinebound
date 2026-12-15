// #38 F / #39 F: independent local encounters between available NPCs.
import {districtPlace,isResidentialPlace,residenceForUnit} from '../domain/district.mjs';
import {validMinute,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {minutePlannedAt} from '../domain/minute-routines.mjs';
import {npcIdentity} from '../domain/npc-identities.mjs';
import {autonomousLeisureWindow} from './minute-encounters.mjs';
import {npcActor,activePopulationIds,neighborhoodEnabled,replaceNpcActor,npcActivationMinute} from './minute-population.mjs';
import {initiativeRules} from './social-initiative.mjs';
import {legacyNpcPair,npcPairKey,npcSocialSessions,npcSocialHistories,upgradeNpcSocial,npcHistoryMap,npcLastContactMap} from '../domain/npc-social-state.mjs';
import {localMatchingRules,matchLocalNpcCandidates} from '../domain/local-npc-matching.mjs';
export const npcSocialRules=Object.freeze({interval:initiativeRules.interval,cooldown:MINUTES_PER_DAY,preferredDuration:10,minimumDuration:5,actorCooldown:localMatchingRules.actorCooldown});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const validDuration=n=>n===npcSocialRules.minimumDuration||n===npcSocialRules.preferredDuration;
function location(id,place){
 if(!districtPlace(place))return null;
 if(!isResidentialPlace(place))return place;
 const home=npcIdentity(id)?.home;
 return residenceForUnit(home)?.place===place?'home:'+home:null;
}
const orderOf=ids=>new Map(ids.map((id,i)=>[id,i]));
const legacyOrder=orderOf(legacyNpcPair);
function validPair(ids,allowed){
 return Array.isArray(ids)&&ids.length===2&&allowed.has(ids[0])&&allowed.has(ids[1])&&allowed.get(ids[0])<allowed.get(ids[1]);
}
const pairSince=(state,ids)=>Math.max(0,...ids.map(id=>npcActivationMinute(state.population,id)));
export function configureNpcSocial(state,enabled){
 check(state.population&&state.relationships,'RELATIONSHIPS_REQUIRED');
 check(typeof enabled==='boolean','INVALID_NPC_SOCIAL');
 check(!state.event,'EVENT_PENDING');
 const p={...(state.npcSocial??{version:1,startedAt:state.timeline.minute,active:null,history:null}),enabled};
 return neighborhoodEnabled(state.population)?upgradeNpcSocial(p):p;
}
export function proposeNpcEncounters(state,catalog,durations){
 const p=state.npcSocial,now=state.timeline.minute;
 if(!p?.enabled||state.event||state.initiative?.pending||now<=p.startedAt||now%npcSocialRules.interval!==0)return [];
 const busy=new Set(npcSocialSessions(p).flatMap(a=>a.participants));
 if(state.encounters?.active)busy.add(state.encounters.active.npcId);
 // Match only physically possible pairs. A singleton location (including
 // an individual dwelling) can never produce a session; a cooling-down
 // actor was already discarded by the matcher. Apply those exact filters
 // before the more expensive leisure/route calculation.
 const lastContacts=npcLastContactMap(p),groups=new Map(),candidates=[];
 for(const [order,id] of activePopulationIds(state.population).entries()){
  if(busy.has(id)||now-(lastContacts.get(id)??-Infinity)<npcSocialRules.actorCooldown)continue;
  const actor=npcActor(state,id),loc=location(id,actor.place);
  if(loc===null)continue;
  const group=groups.get(loc)??[];
  group.push({id,order,actor});groups.set(loc,group);
 }
 for(const [loc,group] of groups){
  if(group.length<2)continue;
  for(const {id,order,actor} of group){
   const availableMinutes=autonomousLeisureWindow(actor,catalog,durations);
   if(availableMinutes<npcSocialRules.minimumDuration)continue;
   candidates.push({id,order,location:loc,place:actor.place,availableMinutes,
    social:minutePlannedAt(actor.week,now)==='social'});
  }
 }
 if(candidates.length<2)return [];
 return matchLocalNpcCandidates(candidates,{minute:now,interval:npcSocialRules.interval,pairCooldown:npcSocialRules.cooldown,
  preferredDuration:npcSocialRules.preferredDuration,minimumDuration:npcSocialRules.minimumDuration,
  histories:npcHistoryMap(p),lastContacts}).sessions;
}
// Backwards-compatible query for existing focused two-actor tests/callers.
export const proposeNpcEncounter=(...args)=>proposeNpcEncounters(...args)[0]??null;
// Both actor drafts are prepared before a shared reservation is published.
export function prepareNpcEncounterActor(actor,session,executeActor){
 if(actor.timeline.activity){
  const cancelled=executeActor(actor,{type:'activity.cancel'});
  check(cancelled.ok,cancelled.code);actor=cancelled.state;
 }
 const started=executeActor(actor,{type:'activity.start',id:'conversation',duration:session.end-session.start});
 check(started.ok,started.code);return started.state;
}
export function openNpcEncounter(policy,session){
 const key=npcPairKey(...session.participants);
 return {...policy,active:policy.version===1?{...session}:{...policy.active,[key]:{...session}}};
}
export function reserveNpcEncounter(state,session,executeActor){
 let population=state.population;
 for(const id of session.participants){
  const actor=prepareNpcEncounterActor(npcActor(state,id),session,executeActor);
  population=replaceNpcActor(population,id,actor);
 }
 const p=neighborhoodEnabled(population)?upgradeNpcSocial(state.npcSocial):state.npcSocial;
 return {...state,population,npcSocial:openNpcEncounter(p,session)};
}
export function completeNpcEncounter(policy,session){
 const a=session??npcSocialSessions(policy)[0],key=npcPairKey(...a.participants);
 const prior=policy.version===1?policy.history:policy.history[key],minutes=a.end-a.start;
 check(validDuration(minutes),'INVALID_NPC_ENCOUNTER');
 const h={sessions:(prior?.sessions??0)+1,minutes:(prior?.minutes??0)+minutes,
  firstMinute:prior?.firstMinute??a.start,lastMinute:a.end};
 if(policy.version===1)return {...policy,active:null,history:h};
 const active={...policy.active};delete active[key];
 return {...policy,active,history:{...policy.history,[key]:{participants:[...a.participants],...h}}};
}
export function validateNpcSocial(state){
 if(!Object.hasOwn(state,'npcSocial'))return true;
 const p=state.npcSocial,now=state.timeline.minute,allowed=orderOf(activePopulationIds(state.population));
 check(state.population&&state.relationships&&p&&Object.keys(p).length===5&&[1,2].includes(p.version)&&typeof p.enabled==='boolean'&&
  validMinute(p.startedAt)&&p.startedAt>=state.relationships.startedAt&&p.startedAt<=now&&
  Object.hasOwn(p,'active')&&Object.hasOwn(p,'history'),'INVALID_NPC_SOCIAL');
 if(p.version===2){
  check(neighborhoodEnabled(state.population)&&p.active&&typeof p.active==='object'&&!Array.isArray(p.active)&&
   p.history&&typeof p.history==='object'&&!Array.isArray(p.history),'INVALID_NPC_SOCIAL');
  for(const [key,a] of Object.entries(p.active))check(a&&validPair(a.participants,allowed)&&key===npcPairKey(...a.participants),'INVALID_NPC_ENCOUNTER');
  for(const [key,h] of Object.entries(p.history))check(h&&validPair(h.participants,allowed)&&key===npcPairKey(...h.participants),'INVALID_NPC_SOCIAL_HISTORY');
 }else{
  check(p.active===null||(p.active&&validPair(p.active.participants,legacyOrder)),'INVALID_NPC_ENCOUNTER');
  check(p.history===null||(p.history&&Object.keys(p.history).length===4),'INVALID_NPC_SOCIAL_HISTORY');
 }
 const histories=npcSocialHistories(p),byPair=new Map(),last=new Map(),totals=new Map(),ends=new Map();
 for(const h of histories){
  check(h&&Object.keys(h).length===5&&validPair(h.participants,allowed)&&Number.isSafeInteger(h.sessions)&&h.sessions>0&&Number.isSafeInteger(h.minutes)&&
   h.minutes>=h.sessions*npcSocialRules.minimumDuration&&h.minutes<=h.sessions*npcSocialRules.preferredDuration&&
   h.minutes%npcSocialRules.minimumDuration===0&&validMinute(h.firstMinute)&&validMinute(h.lastMinute)&&
   h.firstMinute>p.startedAt&&h.firstMinute>=pairSince(state,h.participants)&&h.firstMinute%npcSocialRules.interval===0&&h.lastMinute<=now&&
   validDuration(h.lastMinute%npcSocialRules.interval)&&
   h.lastMinute-h.firstMinute>=h.minutes+(h.sessions-1)*npcSocialRules.cooldown,'INVALID_NPC_SOCIAL_HISTORY');
  byPair.set(npcPairKey(...h.participants),h);
  for(const id of h.participants){
   last.set(id,Math.max(last.get(id)??-Infinity,h.lastMinute));
   totals.set(id,(totals.get(id)??0)+h.minutes);
   const times=ends.get(id)??[];times.push(h.lastMinute);ends.set(id,times);
  }
 }
 for(const [id,n] of totals){
  check(n<=now-Math.max(p.startedAt,pairSince(state,[id])),'INVALID_NPC_SOCIAL_HISTORY');
  const times=ends.get(id).sort((a,b)=>a-b);
  for(let i=1;i<times.length;i++)check(times[i]-times[i-1]>=npcSocialRules.actorCooldown+npcSocialRules.minimumDuration,'INVALID_NPC_SOCIAL_HISTORY');
 }
 const occupied=new Set();
 for(const a of npcSocialSessions(p)){
  check(a&&Object.keys(a).length===4&&validPair(a.participants,allowed)&&validMinute(a.start)&&validMinute(a.end)&&
   validDuration(a.end-a.start)&&a.start>p.startedAt&&a.start>=pairSince(state,a.participants)&&a.start%npcSocialRules.interval===0&&a.start<=now&&now<a.end&&
   location(a.participants[0],a.place)!==null&&location(a.participants[0],a.place)===location(a.participants[1],a.place)&&
   a.start-(byPair.get(npcPairKey(...a.participants))?.lastMinute??-Infinity)>=npcSocialRules.cooldown&&
   !a.participants.includes(state.encounters?.active?.npcId)&&!a.participants.includes(state.initiative?.pending?.npcId),'INVALID_NPC_ENCOUNTER');
  for(const id of a.participants){
   check(!occupied.has(id)&&a.start-(last.get(id)??-Infinity)>=npcSocialRules.actorCooldown,'INVALID_NPC_ENCOUNTER');
   occupied.add(id);
   const npc=npcActor(state,id),activity=npc.timeline.activity;
   check(npc.place===a.place&&activity?.id==='conversation'&&activity.start===a.start&&activity.end===a.end&&
    !activity.secondary,'INVALID_NPC_ENCOUNTER');
  }
 }
 return true;
}

// #38 H4b: shared NPC consent and matching on the spatial index.
// No player interactions, invented contacts or all-pairs enumeration.
import {activities} from '../engine.mjs';
import {minutePlannedAt} from '../domain/minute-routines.mjs';
import {npcHistoryMap,npcLastContactMap,npcSocialSessions} from '../domain/npc-social-state.mjs';
import {matchLocalNpcCandidates} from '../domain/local-npc-matching.mjs';
import {autonomousLeisureWindow} from './minute-encounters.mjs';
import {npcSocialRules} from './npc-social.mjs';

export function proposeIndexedNpcEncounters(index,policy,readActor,order,durations,playerPartner=null){
 const now=index.minute;
 const empty={sessions:[],candidateChecks:0,eligible:0,groups:0,consentChecks:0};
 if(!policy?.enabled||now<=policy.startedAt||now%npcSocialRules.interval!==0)return empty;
 const busy=new Set(npcSocialSessions(policy).flatMap(s=>s.participants));
 if(playerPartner!==null)busy.add(playerPartner);
 const lastContacts=npcLastContactMap(policy),histories=npcHistoryMap(policy),candidates=[];
 let consentChecks=0;
 for(const {location,place,ids} of index.meetingGroups()){
  const available=ids.filter(id=>!busy.has(id)&&now-(lastContacts.get(id)??-Infinity)>=npcSocialRules.actorCooldown);
  if(available.length<2)continue;
  for(const id of available){
   const actor=readActor(id);consentChecks++;
   // The internal registry may omit a provably unavailable quiet sleeper.
   // Count the candidate check, but never read its stale physiology.
   if(actor===null)continue;
   if(actor.timeline.minute!==now||actor.place!==place)throw new Error('STALE_HYBRID_SOCIAL_CANDIDATE');
   const availableMinutes=autonomousLeisureWindow(actor,activities,durations);
   if(availableMinutes<npcSocialRules.minimumDuration)continue;
   candidates.push({id,order:order.get(id),location,place,availableMinutes,
    social:minutePlannedAt(actor.week,now)==='social'});
  }
 }
 if(candidates.length<2)return {...empty,eligible:candidates.length,consentChecks};
 return {...matchLocalNpcCandidates(candidates,{minute:now,interval:npcSocialRules.interval,
  pairCooldown:npcSocialRules.cooldown,preferredDuration:npcSocialRules.preferredDuration,
  minimumDuration:npcSocialRules.minimumDuration,histories,lastContacts}),consentChecks};
}

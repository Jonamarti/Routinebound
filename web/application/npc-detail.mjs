// #38 K1: derived simulation-detail priority. This is an internal,
// read-only projection of a committed world minute, not a second clock,
// player knowledge, or a persisted property of an actor.
import {activePopulationIds} from './minute-population.mjs';
import {localNpcContacts} from './npc-perception.mjs';
import {npcSocialSessions} from '../domain/npc-social-state.mjs';

export function npcDetailPlan(state,{localContacts=null}={}){
 const ids=activePopulationIds(state.population);
 // Internal read-only projection from a reconciled spatial index.
 // Never infer identity knowledge from these contacts.
 let local;
 if(localContacts===null)local=localNpcContacts(state);
 else{
  const active=new Set(ids),seen=new Set();
  if(!Array.isArray(localContacts))throw new RangeError('INVALID_INDEXED_DETAIL_CONTACTS');
  for(const c of localContacts){
   if(!c||!active.has(c.id)||seen.has(c.id))throw new RangeError('INVALID_INDEXED_DETAIL_CONTACTS');
   seen.add(c.id);
  }
  local=localContacts;
 }
 const priority=new Set(local.map(n=>n.id));
 const invitation=state.initiative?.pending?.npcId;
 const encounter=state.encounters?.active?.npcId;
 if(invitation)priority.add(invitation);
 if(encounter)priority.add(encounter);
 for(const session of npcSocialSessions(state.npcSocial)){
  for(const id of session.participants)priority.add(id);
 }
 const lod0=[],lod1=[];
 // Stable partition of existing identity records only. A remote known
 // contact is not local by virtue of being known. Reserved remote pairs
 // are detailed but are not added to the player's perceived contacts.
 for(const id of ids){
  (priority.has(id)?lod0:lod1).push(id);
 }
 return {minute:state.timeline.minute,local,lod0,lod1};
}

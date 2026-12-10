// #39 B: initial relationships come from existing world identities, not
// fabricated encounters. Only these four directed edges are instantiated.
import {world} from '../world.mjs';
import {relationshipKey,createRelationshipStore,validateRelationshipStore,recordRelationshipContact,relationshipView} from '../domain/relationships.mjs';
const definitions=Object.freeze([
 Object.freeze({from:'p',to:'m',kind:'family',response:'steady',closeness:7800,trust:8200}),
 Object.freeze({from:'m',to:'p',kind:'family',response:'warm',closeness:8600,trust:8800}),
 Object.freeze({from:'p',to:'f',kind:'friend',response:'warm',closeness:6500,trust:6800}),
 Object.freeze({from:'f',to:'p',kind:'friend',response:'reserved',closeness:5800,trust:6000})
]);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export const createWorldRelationships=minute=>createRelationshipStore(minute,definitions);
export function validateWorldRelationships(state){
 if(!Object.hasOwn(state,'relationships'))return true;
 const store=state.relationships;
 check(state.population&&store,'INVALID_RELATIONSHIP_STORE');
 validateRelationshipStore(store,state.timeline.minute,new Set(world.npcs.map(n=>n.id)));
 check(Object.keys(store.edges).length===definitions.length,'INVALID_RELATIONSHIP_STORE');
 for(const d of definitions){
  const edge=store.edges[relationshipKey(d.from,d.to)];
  check(edge&&edge.kind===d.kind&&edge.response===d.response,'INVALID_RELATIONSHIP_PROFILE');
  const reverse=store.edges[relationshipKey(d.to,d.from)];
  check(reverse&&edge.anchorMinute===reverse.anchorMinute&&edge.contactDay===reverse.contactDay&&
   edge.creditedMinutes===reverse.creditedMinutes,'INVALID_RELATIONSHIP_RECIPROCITY');
  const npcId=d.from==='p'?d.to:d.from,history=state.encounters?.history[npcId];
  if(edge.contactDay===null)check(edge.closeness===d.closeness&&edge.trust===d.trust,'INVALID_RELATIONSHIP_SCORE');
  else check(history&&edge.anchorMinute<=history.lastMinute&&edge.creditedMinutes<=history.minutes,'INVALID_RELATIONSHIP_CONTACT');
 }
 if(state.encounters?.active)check(state.encounters.active.start>=store.startedAt,'INVALID_RELATIONSHIP_TIME');
 return true;
}
export function applyWorldContact(store,active,minute){
 return store?recordRelationshipContact(store,'p',active.npcId,active.start,minute):store;
}
// Only Alex's own view. Never expose the reverse edge, hidden NPC
// feelings, exact remote position or fabricated pre-activation history.
export function playerRelationship(state,npcId){
 return relationshipView(state.relationships,'p',npcId,state.timeline.minute);
}

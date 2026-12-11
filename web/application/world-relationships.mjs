// #39 B: initial relationships come from existing world identities, not
// fabricated encounters. Four existing edges; other bonds appear on actual contact.
import {npcIdentity,isStranger,playerKnowledge} from '../domain/npc-identities.mjs';
import {activePopulationIds,npcActivationMinute} from './minute-population.mjs';
import {npcSocialHistories,npcPairKey} from '../domain/npc-social-state.mjs';
import {relationshipKey,createRelationshipStore,validateRelationshipStore,recordRelationshipContact,relationshipView} from '../domain/relationships.mjs';
const definitions=Object.freeze([
 Object.freeze({from:'p',to:'m',kind:'family',response:'steady',closeness:7800,trust:8200}),
 Object.freeze({from:'m',to:'p',kind:'family',response:'warm',closeness:8600,trust:8800}),
 Object.freeze({from:'p',to:'f',kind:'friend',response:'warm',closeness:6500,trust:6800}),
 Object.freeze({from:'f',to:'p',kind:'friend',response:'reserved',closeness:5800,trust:6000})
]);
// First real NPC-to-NPC contact creates a sparse acquaintance pair, not
// a pre-existing friendship or an inferred family relationship.
const responseFor=id=>npcIdentity(id)?.response??(id==='m'?'steady':'reserved');
function npcDefinitions([a,b]){
 return [{from:a,to:b,kind:'acquaintance',response:responseFor(a),closeness:500,trust:0},
  {from:b,to:a,kind:'acquaintance',response:responseFor(b),closeness:500,trust:0}];
}
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export const createWorldRelationships=minute=>createRelationshipStore(minute,definitions);
function strangerDefinitions(id){
 return [{from:'p',to:id,kind:'acquaintance',response:'steady',closeness:500,trust:0},
  {from:id,to:'p',kind:'acquaintance',response:npcIdentity(id).response,closeness:500,trust:0}];
}
export function validateWorldRelationships(state){
 if(!Object.hasOwn(state,'relationships'))return true;
 const store=state.relationships;
 check(state.population&&store,'INVALID_RELATIONSHIP_STORE');
 validateRelationshipStore(store,state.timeline.minute,new Set(['p',...activePopulationIds(state.population)]));
 const npcHistories=npcSocialHistories(state.npcSocial),npcHistory=new Map(npcHistories.map(h=>[npcPairKey(...h.participants),h]));
 const newContacts=activePopulationIds(state.population).filter(id=>isStranger(id)&&state.encounters?.history[id]);
 const expected=[...definitions,...npcHistories.flatMap(h=>npcDefinitions(h.participants)),...newContacts.flatMap(strangerDefinitions)];
 check(Object.keys(store.edges).length===expected.length,'INVALID_RELATIONSHIP_STORE');
 for(const d of expected){
  const edge=store.edges[relationshipKey(d.from,d.to)];
  check(edge&&edge.kind===d.kind&&edge.response===d.response,'INVALID_RELATIONSHIP_PROFILE');
  const reverse=store.edges[relationshipKey(d.to,d.from)];
  check(reverse&&edge.anchorMinute===reverse.anchorMinute&&edge.contactDay===reverse.contactDay&&
   edge.creditedMinutes===reverse.creditedMinutes,'INVALID_RELATIONSHIP_RECIPROCITY');
  const npcPair=d.from!=='p'&&d.to!=='p';
  const npcId=d.from==='p'?d.to:d.from,history=npcPair?npcHistory.get(npcPairKey(d.from,d.to)):state.encounters?.history[npcId];
  if(npcPair){
   check(history&&edge.contactDay!==null&&edge.anchorMinute===history.lastMinute&&
    edge.anchorMinute>history.firstMinute&&[5,10].includes(edge.creditedMinutes)&&edge.creditedMinutes<=history.minutes,
    'INVALID_RELATIONSHIP_CONTACT');
  }else if(isStranger(npcId)){
   check(history&&edge.contactDay!==null&&edge.anchorMinute>=npcActivationMinute(state.population,npcId)+1&&edge.anchorMinute<=history.lastMinute&&edge.creditedMinutes<=history.minutes,'INVALID_RELATIONSHIP_CONTACT');
  }else if(edge.contactDay===null)check(edge.closeness===d.closeness&&edge.trust===d.trust,'INVALID_RELATIONSHIP_SCORE');
  else check(history&&edge.anchorMinute<=history.lastMinute&&edge.creditedMinutes<=history.minutes,'INVALID_RELATIONSHIP_CONTACT');
 }
 if(state.encounters?.active)check(state.encounters.active.start>=store.startedAt,'INVALID_RELATIONSHIP_TIME');
 return true;
}
export function applyWorldContact(store,active,minute){
 if(!store||minute===active.start)return store;
 const id=active.npcId,first=isStranger(id)&&!Object.hasOwn(store.edges,relationshipKey('p',id));
 const seeded=first?{...store,edges:{...store.edges,...createRelationshipStore(active.start,strangerDefinitions(id)).edges}}:store;
 return recordRelationshipContact(seeded,'p',id,active.start,minute);
}
export function applyNpcContact(store,active){
 const [from,to]=active.participants;
 const first=!Object.hasOwn(store.edges,relationshipKey(from,to));
 // Seed at the first encounter boundary, then immediately credit its real
 // minutes. No uncredited/fictitious historical edges are persisted.
 const seeded=first?{...store,edges:{...store.edges,...createRelationshipStore(active.start,npcDefinitions(active.participants)).edges}}:store;
 return recordRelationshipContact(seeded,from,to,active.start,active.end);
}
// Only Alex's own view. Never expose the reverse edge, hidden NPC
// feelings, exact remote position or fabricated pre-activation history.
export function playerRelationship(state,npcId){
 return playerKnowledge(state,npcId)?relationshipView(state.relationships,'p',npcId,state.timeline.minute):null;
}

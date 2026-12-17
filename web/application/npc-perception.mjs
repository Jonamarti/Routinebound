// #38 A: conservative local perception, independent of camera or map selection.
// A place node is not a warrant to see into another private dwelling.
import {world} from '../world.mjs';
import {isResidentialPlace,residenceForUnit} from '../domain/district.mjs';
import {currentWalkingPosition,simulationWalkingGraph} from '../domain/walking.mjs';
import {activePopulationIds,npcActor} from './minute-population.mjs';
import {npcIdentity,perceivedNpcName} from '../domain/npc-identities.mjs';
export const npcPerceptionMeters=80;
export function pedestrian(actor){
 const active=actor.timeline.activity;
 return active?.id!=='travel'||active.route?.mode==='walk';
}
export function streetDistance(a,b){
 if(a.node!==undefined&&b.node!==undefined)return a.node===b.node?0:Infinity;
 if(a.edge&&b.edge)return a.edge===b.edge?Math.abs(a.offset-b.offset):Infinity;
 const node=a.node??b.node,point=a.edge?a:b;
 const e=simulationWalkingGraph.edges.find(e=>e.id===point.edge);
 if(!e)return Infinity;
 return node===e.a?point.offset:node===e.b?e.meters-point.offset:Infinity;
}
// One contact can be checked directly, without scanning the population.
function contactFor(state,id,origin,playerHome){
 const n=npcIdentity(id),actor=npcActor(state,id);
 if(!n||!actor)return null;
 // Public locations are coarse shared spaces in this prototype; home
 // is a building containing distinct private apartments.
 const inside=state.place!==null&&actor.place===state.place&&
  (!isResidentialPlace(state.place)||(playerHome===n.home&&residenceForUnit(n.home)?.place===state.place));
 if(inside)return {id,name:perceivedNpcName(state,id),position:currentWalkingPosition(actor),context:'place'};
 if(state.place!==null||actor.place!==null||!pedestrian(state)||!pedestrian(actor))return null;
 const position=currentWalkingPosition(actor);
 return streetDistance(origin,position)<=npcPerceptionMeters?
  {id,name:perceivedNpcName(state,id),position,context:'street'}:null;
}
export function localNpcContact(state,id){
 if(!state.population||!state.mobility||!Object.hasOwn(state.population.actors,id))return null;
 const playerHome=world.npcs.find(n=>n.id==='p').home;
 return contactFor(state,id,state.place===null?currentWalkingPosition(state):null,playerHome);
}
export function localNpcContacts(state){
 if(!state.population||!state.mobility)return [];
 const playerHome=world.npcs.find(n=>n.id==='p').home;
 const origin=state.place===null?currentWalkingPosition(state):null;
 const result=[];
 for(const id of activePopulationIds(state.population)){
  const contact=contactFor(state,id,origin,playerHome);
  if(contact)result.push(contact);
 }
 return result;
}

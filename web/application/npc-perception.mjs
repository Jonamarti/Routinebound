// #38 A: conservative local perception, independent of camera or map selection.
// A place node is not a warrant to see into another private dwelling.
import {world} from '../world.mjs';
import {currentWalkingPosition,walkingGraph} from '../domain/walking.mjs';
import {activePopulationIds,npcActor} from './minute-population.mjs';
import {npcIdentity,perceivedNpcName} from '../domain/npc-identities.mjs';
export const npcPerceptionMeters=80;
function pedestrian(actor){
 const active=actor.timeline.activity;
 return active?.id!=='travel'||active.route?.mode==='walk';
}
function streetDistance(a,b){
 if(a.node!==undefined&&b.node!==undefined)return a.node===b.node?0:Infinity;
 if(a.edge&&b.edge)return a.edge===b.edge?Math.abs(a.offset-b.offset):Infinity;
 const node=a.node??b.node,point=a.edge?a:b;
 const e=walkingGraph.edges.find(e=>e.id===point.edge);
 if(!e)return Infinity;
 return node===e.a?point.offset:node===e.b?e.meters-point.offset:Infinity;
}
export function localNpcContacts(state){
 if(!state.population||!state.mobility)return [];
 const player=world.npcs.find(n=>n.id==='p'),origin=currentWalkingPosition(state);
 const result=[];
 for(const id of activePopulationIds(state.population)){
  const n=npcIdentity(id),actor=npcActor(state,id),position=currentWalkingPosition(actor);
  // Public locations are coarse shared spaces in this prototype; home
  // is a building containing distinct private apartments.
  const inside=state.place!==null&&actor.place===state.place&&
   (state.place!=='home'||player.home===n.home);
  const street=state.place===null&&actor.place===null&&pedestrian(state)&&pedestrian(actor)&&
   streetDistance(origin,position)<=npcPerceptionMeters;
  if(inside||street)result.push({id,name:perceivedNpcName(state,id),position,context:street?'street':'place'});
 }
 return result;
}

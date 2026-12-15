// #38 H1: proposed simulation LOD policy, independent of rendering.
// Read-only internal projection. Existing production npcDetailPlan remains
// authoritative until the hybrid transaction is integrated.
import {npcDetailPlan} from './npc-detail.mjs';
import {activePopulationIds} from './minute-population.mjs';
import {playerKnowledge} from '../domain/npc-identities.mjs';
import {relationshipKey,projectRelationship} from '../domain/relationships.mjs';

export const simulationLod=Object.freeze({player:0,detailed:1,known:2,individual:3,aggregate:4});
function closeBond(state,id){
 for(const [from,to] of [['p',id],[id,'p']]){
  const edge=state.relationships?.edges[relationshipKey(from,to)];
  if(!edge)continue;
  // Family and established friendships stay detailed while relevant.
  // Existing relationship-view thresholds supply provisional cutoffs;
  // they are not saved attributes or a new relationship scoring system.
  if(edge.kind==='family')return true;
  const {closeness}=projectRelationship(edge,state.timeline.minute);
  if(edge.kind==='friend'&&closeness>=4000||closeness>=7500)return true;
 }
 return false;
}
export function hybridDetailPlan(state,{dependencyIds=[],localContacts=null}={}){
 const ids=activePopulationIds(state.population),active=new Set(ids);
 if(!Array.isArray(dependencyIds)||dependencyIds.some(id=>!active.has(id)))
  throw new RangeError('INVALID_HYBRID_DEPENDENCY');
 const priority=new Set(npcDetailPlan(state,{localContacts}).lod0),dependencies=new Set(dependencyIds);
 const plan={minute:state.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:[],lod4:[],reasons:{}};
 for(const id of ids){
  const reasons=[];
  if(priority.has(id))reasons.push('local-or-reserved');
  if(dependencies.has(id))reasons.push('causal-dependency');
  if(closeBond(state,id))reasons.push('close-bond');
  if(reasons.length)plan.lod1.push(id);
  else if(playerKnowledge(state,id)||(state.encounters?.history[id]?.minutes??0)>0){
   plan.lod2.push(id);reasons.push('known-or-contacted');
  }else{
   plan.lod3.push(id);reasons.push('background-individual');
  }
  plan.reasons[id]=reasons;
 }
 // LOD4 is not an alias for unknown individuals. It is reserved for an
 // exclusive aggregate population ledger, not enabled by this cut.
 return plan;
}

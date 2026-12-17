// #152 I1: internal staging boundary for the canonical population.
// Alex has already advanced in a private draft. Use the actual committed
// prefix of that draft, never the requested command length or a second clock.
// No publication, social decisions, save format, or hybrid activation here.
import {validMinute,MINUTES_PER_WEEK} from '../domain/clock.mjs';
import {advancePopulation} from './minute-population.mjs';
import {npcDetailPlan} from './npc-detail.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function stagePopulationBoundary(world,playerResult,dispatch,npcDraft=null,metrics=null){
 const from=world?.timeline?.minute,until=playerResult?.state?.timeline?.minute;
 const elapsed=playerResult?.elapsed;
 check(world?.population&&playerResult?.ok===true&&typeof dispatch==='function'&&
  validMinute(from)&&validMinute(until)&&Number.isSafeInteger(elapsed)&&
  elapsed>=0&&elapsed<=MINUTES_PER_WEEK&&until-from===elapsed,'INVALID_WORLD_POPULATION_BOUNDARY');
 // Preserve existing exact-horizon classification at the committed start.
 // Reservations and public perception are derived from that same snapshot.
 if(metrics){metrics.worldSlices++;if(elapsed>1)metrics.detailPlans++;}
 const remote=elapsed>1?new Set(npcDetailPlan(world).lod1):null;
 return advancePopulation(world.population,from,elapsed,(actor,command,id)=>
  dispatch(actor,command,world.automaticHydration===true,remote?.has(id)===true,npcDraft,metrics));
}

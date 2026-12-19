// #127 read-only catalogue audit, not a market or a public player view.
import {activePopulationIds} from '../application/minute-population.mjs';
import {districtBuildings,residenceForUnit} from '../domain/district.mjs';
import {createScaleDistrictPlan} from '../domain/scale-district-catalog.mjs';
import {npcIdentity} from '../domain/npc-identities.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function auditResidenceRoster(state){
 const ids=activePopulationIds(state.population),count=ids.length;
 const buildings=[...districtBuildings,...(count>100?createScaleDistrictPlan(count).buildings:[])];
 const catalog=new Map(),routeSet=new Set();
 for(const b of buildings){
  routeSet.add(b.place);
  for(const u of b.units){
   check(!catalog.has(u.id),'DUPLICATE_RESIDENCE_UNIT');
   const r=residenceForUnit(u.id);
   check(r?.place===b.place&&r.capacity>0,'INVALID_RESIDENCE_CATALOG');
   catalog.set(u.id,{place:b.place,capacity:r.capacity,residents:[]});
  }
 }
 const authoredOnly=[];
 for(const id of ['p',...ids]){
  const actor=id==='p'?state:state.population.actors[id];
  const home=actor.residenceUnit??npcIdentity(id)?.home;
  const unit=catalog.get(home);
  check(unit,'UNKNOWN_RESIDENCE_UNIT');
  if(actor.residenceUnit===undefined)authoredOnly.push(id);
  check(unit.residents.length<unit.capacity,'RESIDENCE_CAPACITY_EXCEEDED');
  unit.residents.push(id);
 }
 const rows=[...catalog],occupied=rows.filter(([,u])=>u.residents.length>0);
 return {npcCount:count,routeNodes:routeSet.size,catalogUnits:rows.length,assignedUnits:occupied.length,
  sharedUnits:occupied.filter(([,u])=>u.residents.length>1).map(([id,u])=>({id,residents:u.residents})),
  withoutKnownAssignment:rows.length-occupied.length,authoredOnly,
  verifiedRentOffers:0,offerStatus:'ownership_and_availability_unmodeled'};
}

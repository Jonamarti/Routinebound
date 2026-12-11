// #38 L2a: granular district infrastructure. The legacy hourly world is
// unchanged. Additional nodes are leaves of the old pedestrian graph.
import {world} from '../world.mjs';
const freeze=o=>Object.freeze(o);
const makeUnits=(id,floors)=>freeze(Array.from({length:floors*4},(_,i)=>
 freeze({id:id+'-'+(i+1),floor:1+Math.floor(i/4),number:1+i%4})));
export const districtBuildings=freeze([
 freeze({id:world.building.id,place:'home',floors:world.building.floors,
  units:freeze(world.building.units.map(u=>freeze({...u}))),
  shops:freeze(world.building.shops.map(s=>freeze({...s})))}),
 freeze({id:'b02',place:'home2',floors:5,units:makeUnits('b02',5),
  shops:freeze([freeze({id:'b02-l1',use:'comercio'}),freeze({id:'b02-l2',use:'vacante'})])})
]);
export const districtPlaces=freeze([...world.places,
 freeze({id:'home2',name:'Bloque 02',x:18,y:48,icon:'⌂',description:'Acceso al segundo bloque residencial del barrio Norte.'}),
 freeze({id:'work2',name:'Comercio · bloque 02',x:84,y:48,icon:'▣',description:'Segundo centro de trabajo del barrio. Acceso peatonal desde la biblioteca.'})
]);
export const districtWalkingEdges=freeze([
 freeze(['school','home2',480]),freeze(['school','work2',320])
]);
const places=new Map(districtPlaces.map(p=>[p.id,p]));
const buildings=new Map(districtBuildings.map(b=>[b.place,b]));
const residences=new Map(districtBuildings.flatMap(b=>b.units.map(u=>[u.id,
 freeze({unit:u.id,building:b.id,place:b.place,capacity:2})])));
const capacities=freeze({
 work:freeze({label:'Puestos de trabajo',limit:10}),
 work2:freeze({label:'Puestos de trabajo',limit:10}),
 school:freeze({label:'Plazas de estudio',limit:16}),
 park:freeze({label:'Visitantes',limit:40}),
 gym:freeze({label:'Participantes',limit:30})
});
export const districtPlace=id=>places.get(id)??null;
export const buildingAtPlace=id=>buildings.get(id)??null;
export const isResidentialPlace=id=>buildings.has(id);
export const residenceForUnit=id=>residences.get(id)??null;
export const districtPlaceCapacity=id=>Object.hasOwn(capacities,id)?capacities[id]:null;
export const workplaceCapacity=id=>id==='work'||id==='work2'?capacities[id].limit:0;
export const actorHomePlace=actor=>residenceForUnit(actor.residenceUnit)?.place??'home';
// Remap only the existing personal care and paid-work activities. All
// other destinations retain their canonical catalogue semantics.
export function requiredActivityPlace(actor,id,activity){
 if(activity.place==='home'&&['sleep','eat','hygiene'].includes(id))return actorHomePlace(actor);
 if(id==='work'&&activity.place==='work')return actor.workplace??'work';
 return activity.place??null;
}
export function residentSiteOptions(identity){
 const residence=residenceForUnit(identity.home);
 return {...(residence?.place==='home2'?{residenceUnit:identity.home}:{}),
  ...(identity.workplace&&identity.workplace!=='work'?{workplace:identity.workplace}:{})};
}
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
// Validate assigned housing, work and study places, not real-time
// admission. No temporary visitor or queue is inferred by this registry.
export function validateDistrictRoster(identities){
 const ids=new Set(),homes=new Map(),residential={home:0,home2:0},workplaces={work:0,work2:0};
 let students=0;
 for(const n of identities){
  check(n&&typeof n.id==='string'&&n.id.length>0&&!ids.has(n.id),'DUPLICATE_DISTRICT_IDENTITY');
  ids.add(n.id);
  const residence=residenceForUnit(n.home);
  check(residence,'UNKNOWN_DISTRICT_RESIDENCE');
  const count=(homes.get(n.home)??0)+1;
  check(count<=residence.capacity,'DISTRICT_RESIDENCE_CAPACITY');
  homes.set(n.home,count);residential[residence.place]++;
  check(typeof n.job==='string'&&n.job.length>0,'INVALID_DISTRICT_OCCUPATION');
  if(n.job==='Estudiante'){
   students++;
   check(students<=capacities.school.limit,'DISTRICT_STUDY_CAPACITY');
  }else{
   const workplace=n.workplace??'work',limit=workplaceCapacity(workplace);
   check(limit>0,'UNKNOWN_DISTRICT_WORKPLACE');
   workplaces[workplace]++;
   check(workplaces[workplace]<=limit,'DISTRICT_WORK_CAPACITY');
  }
 }
 return {residents:ids.size,occupiedUnits:homes.size,residential,workplaces,students};
}

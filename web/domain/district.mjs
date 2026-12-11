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
  shops:freeze([freeze({id:'b02-l1',use:'comercio'}),freeze({id:'b02-l2',use:'vacante'})])}),
 freeze({id:'b03',place:'home3',floors:5,units:makeUnits('b03',5),
  shops:freeze([freeze({id:'b03-l1',use:'comercio'}),freeze({id:'b03-l2',use:'comercio'})])})
]);
export const districtPlaces=freeze([...world.places,
 freeze({id:'home2',name:'Bloque 02',x:18,y:48,icon:'⌂',description:'Acceso al segundo bloque residencial del barrio Norte.'}),
 freeze({id:'work2',name:'Comercio · bloque 02',x:84,y:48,icon:'▣',description:'Segundo centro de trabajo del barrio. Acceso peatonal desde la biblioteca.'}),
 freeze({id:'home3',name:'Bloque 03',x:46,y:10,icon:'⌂',description:'Tercer bloque residencial del barrio Norte.'}),
 freeze({id:'work3',name:'Comercio · bloque 03 A',x:88,y:12,icon:'▣',description:'Primer local de trabajo del tercer bloque.'}),
 freeze({id:'work4',name:'Comercio · bloque 03 B',x:88,y:88,icon:'▣',description:'Segundo local de trabajo del tercer bloque.'}),
 freeze({id:'school2',name:'Centro de formación',x:46,y:88,icon:'▤',description:'Segundo espacio de estudio y formación del distrito.'})
]);
export const districtWalkingEdges=freeze([
 freeze(['school','home2',480]),freeze(['school','work2',320]),
 freeze(['school','home3',560]),freeze(['school','work3',400]),
 freeze(['school','work4',480]),freeze(['school','school2',640])
]);
const places=new Map(districtPlaces.map(p=>[p.id,p]));
const buildings=new Map(districtBuildings.map(b=>[b.place,b]));
const residences=new Map(districtBuildings.flatMap(b=>b.units.map(u=>[u.id,
 freeze({unit:u.id,building:b.id,place:b.place,capacity:2})])));
const capacities=freeze({
 work:freeze({label:'Puestos de trabajo',limit:10}),
 work2:freeze({label:'Puestos de trabajo',limit:10}),
 work3:freeze({label:'Puestos de trabajo',limit:10}),
 work4:freeze({label:'Puestos de trabajo',limit:10}),
 school:freeze({label:'Plazas de estudio',limit:16}),
 school2:freeze({label:'Plazas de estudio',limit:16}),
 park:freeze({label:'Visitantes',limit:40}),
 gym:freeze({label:'Participantes',limit:30})
});
export const districtPlace=id=>places.get(id)??null;
export const buildingAtPlace=id=>buildings.get(id)??null;
export const isResidentialPlace=id=>buildings.has(id);
export const residenceForUnit=id=>residences.get(id)??null;
export const districtPlaceCapacity=id=>Object.hasOwn(capacities,id)?capacities[id]:null;
const workplaceIds=new Set(['work','work2','work3','work4']),studyPlaceIds=new Set(['school','school2']);
export const workplaceCapacity=id=>workplaceIds.has(id)?capacities[id].limit:0;
export const studyPlaceCapacity=id=>studyPlaceIds.has(id)?capacities[id].limit:0;
export const actorHomePlace=actor=>residenceForUnit(actor.residenceUnit)?.place??'home';
// Remap only the existing personal care and paid-work activities. All
// other destinations retain their canonical catalogue semantics.
export function requiredActivityPlace(actor,id,activity){
 if(activity.place==='home'&&['sleep','eat','hygiene'].includes(id))return actorHomePlace(actor);
 if(id==='work'&&activity.place==='work')return actor.workplace??'work';
 if(id==='study'&&activity.place==='school')return actor.studyPlace??'school';
 return activity.place??null;
}
export function residentSiteOptions(identity){
 const residence=residenceForUnit(identity.home);
 return {...(residence&&residence.place!=='home'?{residenceUnit:identity.home}:{}),
  ...(identity.workplace&&identity.workplace!=='work'?{workplace:identity.workplace}:{}),
  ...(identity.studyPlace&&identity.studyPlace!=='school'?{studyPlace:identity.studyPlace}:{})};
}
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
// Validate assigned housing, work and study places, not real-time
// admission. No temporary visitor or queue is inferred by this registry.
export function validateDistrictRoster(identities){
 const ids=new Set(),homes=new Map(),residential={home:0,home2:0},workplaces={work:0,work2:0};
 let students=0;const studySites={school:0,school2:0};
 for(const n of identities){
  check(n&&typeof n.id==='string'&&n.id.length>0&&!ids.has(n.id),'DUPLICATE_DISTRICT_IDENTITY');
  ids.add(n.id);
  const residence=residenceForUnit(n.home);
  check(residence,'UNKNOWN_DISTRICT_RESIDENCE');
  const count=(homes.get(n.home)??0)+1;
  check(count<=residence.capacity,'DISTRICT_RESIDENCE_CAPACITY');
  homes.set(n.home,count);residential[residence.place]=(residential[residence.place]??0)+1;
  check(typeof n.job==='string'&&n.job.length>0,'INVALID_DISTRICT_OCCUPATION');
  if(n.job==='Estudiante'){
   const studyPlace=n.studyPlace??'school',limit=studyPlaceCapacity(studyPlace);
   check(limit>0,'UNKNOWN_DISTRICT_STUDY_PLACE');
   students++;studySites[studyPlace]++;
   check(studySites[studyPlace]<=limit,'DISTRICT_STUDY_CAPACITY');
   if(Object.hasOwn(n,'partTimeWorkplace'))check(workplaceCapacity(n.partTimeWorkplace)>0,'UNKNOWN_DISTRICT_WORKPLACE');
  }else{
   const workplace=n.workplace??'work',limit=workplaceCapacity(workplace);
   check(limit>0,'UNKNOWN_DISTRICT_WORKPLACE');
   workplaces[workplace]=(workplaces[workplace]??0)+1;
   check(workplaces[workplace]<=limit,'DISTRICT_WORK_CAPACITY');
  }
 }
 return {residents:ids.size,occupiedUnits:homes.size,residential,workplaces,students,
  ...(studySites.school2?{studySites}:{})};
}

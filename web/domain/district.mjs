// #38 L2a: granular district infrastructure. The legacy hourly world is
// unchanged. Additional nodes are leaves of the old pedestrian graph.
import {world} from '../world.mjs';
import {createScaleDistrictPlan} from './scale-district-catalog.mjs';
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
  shops:freeze([freeze({id:'b03-l1',use:'comercio'}),freeze({id:'b03-l2',use:'comercio'})])}),
 ...[4,5,6].map(i=>freeze({id:'b0'+i,place:'home'+i,floors:5,units:makeUnits('b0'+i,5),
  shops:freeze([freeze({id:'b0'+i+'-l1',use:i===6?'vacante':'comercio'}),freeze({id:'b0'+i+'-l2',use:i===6?'vacante':'comercio'})])}))
]);
export const districtPlaces=freeze([...world.places,
 freeze({id:'food-bank',name:'Banco de alimentos',shortLabel:'Banco alimentos',x:34,y:56,icon:'▣',description:'Punto vecinal de distribución de ayuda alimentaria.'}),
 freeze({id:'home2',name:'Bloque 02',x:18,y:48,icon:'⌂',description:'Acceso al segundo bloque residencial del barrio Norte.'}),
 freeze({id:'work2',name:'Comercio · bloque 02',x:84,y:48,icon:'▣',description:'Segundo centro de trabajo del barrio. Acceso peatonal desde la biblioteca.'}),
 freeze({id:'home3',name:'Bloque 03',x:46,y:10,icon:'⌂',description:'Tercer bloque residencial del barrio Norte.'}),
 freeze({id:'work3',name:'Comercio · bloque 03 A',x:88,y:12,icon:'▣',description:'Primer local de trabajo del tercer bloque.'}),
 freeze({id:'work4',name:'Comercio · bloque 03 B',x:88,y:88,icon:'▣',description:'Segundo local de trabajo del tercer bloque.'}),
 freeze({id:'school2',name:'Centro de formación',x:46,y:88,icon:'▤',description:'Segundo espacio de estudio y formación del distrito.'}),
 // New branches retain every old coordinate, route and destination ID.
 freeze({id:'home4',name:'Bloque 04',shortLabel:'B04',x:30,y:8,icon:'⌂',description:'Bloque residencial del sector norte.'}),
 freeze({id:'home5',name:'Bloque 05',shortLabel:'B05',x:31,y:90,icon:'⌂',description:'Bloque residencial del sector sur.'}),
 freeze({id:'home6',name:'Bloque 06',shortLabel:'B06',x:13,y:90,icon:'⌂',description:'Bloque residencial del sector sur.'}),
 freeze({id:'work5',name:'Comercio · bloque 04 A',shortLabel:'C04 A',x:9,y:8,icon:'▣',description:'Primer comercio del bloque 04.'}),
 freeze({id:'work6',name:'Comercio · bloque 04 B',shortLabel:'C04 B',x:61,y:8,icon:'▣',description:'Segundo comercio del bloque 04.'}),
 freeze({id:'work7',name:'Comercio · bloque 05 A',shortLabel:'C05 A',x:61,y:90,icon:'▣',description:'Primer comercio del bloque 05.'}),
 freeze({id:'work8',name:'Comercio · bloque 05 B',shortLabel:'C05 B',x:9,y:58,icon:'▣',description:'Segundo comercio del bloque 05.'}),
 freeze({id:'school3',name:'Aula norte',shortLabel:'Aula N',x:34,y:31,icon:'▤',description:'Centro de estudio del sector norte.'}),
 freeze({id:'school4',name:'Aula sur',shortLabel:'Aula S',x:36,y:70,icon:'▤',description:'Centro de estudio del sector sur.'}),
 freeze({id:'park2',name:'Parque norte',shortLabel:'Parque N',x:6,y:36,icon:'♧',description:'Paseo y encuentros vecinales del sector norte.'}),
 freeze({id:'gym2',name:'Dojo sur',shortLabel:'Dojo S',x:91,y:65,icon:'◇',description:'Segundo centro de entrenamiento y vida social.'})
]);
export const districtWalkingEdges=freeze([
 freeze(['school','food-bank',240]),
 freeze(['school','home2',480]),freeze(['school','work2',320]),
 freeze(['school','home3',560]),freeze(['school','work3',400]),
 freeze(['school','work4',480]),freeze(['school','school2',640]),
 freeze(['home3','home4',400]),freeze(['home4','work5',240]),freeze(['home4','work6',320]),
 freeze(['home4','school3',320]),freeze(['home4','park2',400]),
 freeze(['school2','home5',320]),freeze(['home5','home6',240]),
 freeze(['home5','work7',240]),freeze(['home5','work8',320]),freeze(['home5','school4',320]),freeze(['home5','gym2',400])
]);
// Extended topology is available to the simulation; the legacy catalogue
// remains the presentation/reference catalogue for existing games.
const scale=createScaleDistrictPlan(1000);
const scalePlaces=scale.sectors.flatMap((sector,i)=>sector.places.map(p=>freeze({
 id:p.id,name:p.id,icon:p.kind==='home'?'⌂':'·',
 x:130+(i%6)*100+p.xMeters/10,y:30+Math.floor(i/6)*100+p.yMeters/10,
 description:'Sector experimental '+sector.id
})));
export const simulationPlaces=freeze([...districtPlaces,...scalePlaces]);
export const simulationWalkingEdges=freeze([...districtWalkingEdges,...scale.edges]);
const places=new Map(simulationPlaces.map(p=>[p.id,p]));
const buildings=new Map([...districtBuildings,...scale.buildings].map(b=>[b.place,b]));
const residences=new Map([...districtBuildings,...scale.buildings].flatMap(b=>b.units.map(u=>[u.id,
 freeze({unit:u.id,building:b.id,place:b.place,capacity:2})])));
const capacities=freeze({
 ...Object.fromEntries(scale.places.filter(p=>p.capacity!==null).map(p=>[p.id,freeze({label:p.kind,limit:p.capacity})])),
 work:freeze({label:'Puestos de trabajo',limit:10}),
 work2:freeze({label:'Puestos de trabajo',limit:10}),
 work3:freeze({label:'Puestos de trabajo',limit:10}),
 work4:freeze({label:'Puestos de trabajo',limit:10}),
 ...Object.fromEntries([5,6,7,8].map(i=>['work'+i,freeze({label:'Puestos de trabajo',limit:10})])),
 school:freeze({label:'Plazas de estudio',limit:16}),
 school2:freeze({label:'Plazas de estudio',limit:16}),
 school3:freeze({label:'Plazas de estudio',limit:16}),school4:freeze({label:'Plazas de estudio',limit:16}),
 park:freeze({label:'Visitantes',limit:40}),
 gym:freeze({label:'Participantes',limit:30}),
 park2:freeze({label:'Visitantes',limit:40}),gym2:freeze({label:'Participantes',limit:30})
});
// The expanded catalogue is immutable geometry, not permission to visit it.
// A canonical experimental NPC may use its own assigned sector; ordinary
// actors and Alex retain the legacy domain even in an expanded world.
const placeSector=new Map(scale.places.map(p=>[p.id,p.sector]));
const unitSector=new Map(scale.buildings.flatMap(b=>b.units.map(u=>[u.id,b.sector])));
export const scaleSectorOfPlace=id=>placeSector.get(id)??null;
export const actorScaleSector=actor=>unitSector.get(actor.residenceUnit)??null;
export function actorMayUsePlace(actor,id){
 const sector=scaleSectorOfPlace(id);return sector===null||actorScaleSector(actor)===sector;
}
export const districtPlace=id=>places.get(id)??null;
export const buildingAtPlace=id=>buildings.get(id)??null;
export const isResidentialPlace=id=>buildings.has(id);
export const residenceForUnit=id=>residences.get(id)??null;
export const districtPlaceCapacity=id=>Object.hasOwn(capacities,id)?capacities[id]:null;
const workplaceIds=new Set(['work','work2','work3','work4','work5','work6','work7','work8']),studyPlaceIds=new Set(['school','school2','school3','school4']);
const socialPlaceIds=new Set(['park','park2']),trainingPlaceIds=new Set(['gym','gym2']);
for(const p of scale.places){if(p.kind==='work')workplaceIds.add(p.id);if(p.kind==='study')studyPlaceIds.add(p.id);if(p.kind==='social')socialPlaceIds.add(p.id);if(p.kind==='training')trainingPlaceIds.add(p.id);}
export const socialPlaceCapacity=id=>socialPlaceIds.has(id)?capacities[id].limit:0;
export const trainingPlaceCapacity=id=>trainingPlaceIds.has(id)?capacities[id].limit:0;
export const workplaceCapacity=id=>workplaceIds.has(id)?capacities[id].limit:0;
export const studyPlaceCapacity=id=>studyPlaceIds.has(id)?capacities[id].limit:0;
export const actorHomePlace=actor=>residenceForUnit(actor.residenceUnit)?.place??'home';
// Planned activities retain their usual destinations unless an individual
// identity has an explicit assignment. Existing actors keep their sites.
export function requiredActivityPlace(actor,id,activity){
 if(activity.place==='home'&&['sleep','eat','hygiene'].includes(id))return actorHomePlace(actor);
 if(id==='work'&&activity.place==='work')return actor.workplace??'work';
 if(id==='study'&&activity.place==='school')return actor.studyPlace??'school';
 if(id==='social'&&activity.place==='park')return actor.socialPlace??'park';
 if(id==='train'&&activity.place==='gym')return actor.trainingPlace??'gym';
 return activity.place??null;
}
// Unassigned actors (including Alex) may manually use either public
// leisure venue. Automatic planning still uses the canonical destination.
// An explicitly assigned NPC cannot silently substitute its habitual site.
export function activityAllowedAtPlace(actor,id,activity){
 const required=requiredActivityPlace(actor,id,activity);
 if(!required||required===actor.place)return true;
 return id==='social'&&activity.place==='park'&&!Object.hasOwn(actor,'socialPlace')&&socialPlaceCapacity(actor.place)>0||
  id==='train'&&activity.place==='gym'&&!Object.hasOwn(actor,'trainingPlace')&&trainingPlaceCapacity(actor.place)>0;
}
export function residentSiteOptions(identity){
 const residence=residenceForUnit(identity.home);
 return {...(residence&&residence.place!=='home'?{residenceUnit:identity.home}:{}),
  ...(identity.workplace&&identity.workplace!=='work'?{workplace:identity.workplace}:{}),
  ...(identity.studyPlace&&identity.studyPlace!=='school'?{studyPlace:identity.studyPlace}:{}),
  ...(identity.socialPlace?{socialPlace:identity.socialPlace}:{}),
  ...(identity.trainingPlace?{trainingPlace:identity.trainingPlace}:{})};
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
  if(Object.hasOwn(n,'socialPlace'))check(socialPlaceCapacity(n.socialPlace)>0,'UNKNOWN_DISTRICT_SOCIAL_PLACE');
  if(Object.hasOwn(n,'trainingPlace'))check(trainingPlaceCapacity(n.trainingPlace)>0,'UNKNOWN_DISTRICT_TRAINING_PLACE');
  if(n.job==='Estudiante'){
   const studyPlace=n.studyPlace??'school',limit=studyPlaceCapacity(studyPlace);
   check(limit>0,'UNKNOWN_DISTRICT_STUDY_PLACE');
   students++;studySites[studyPlace]=(studySites[studyPlace]??0)+1;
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
  ...(Object.entries(studySites).some(([id,count])=>id!=='school'&&count>0)?{studySites}:{})};
}

// #151 A: immutable prospective expansion beyond the existing 100 NPC.
// This is an allocation/topology plan, NOT an active world or benchmark.
// Keep all legacy catalogue IDs, routes, coordinates and saves unchanged.
import {districtBuildings,districtPlaces} from './district.mjs';
import {prospectiveDistrictWeek} from './district-expansion-plan.mjs';

const freeze=Object.freeze;
export const scaleTargets=freeze([100,250,500,1000]);
export const scalePlanVersion=1;
const baseNpcs=100,sectorSize=50;
const names=freeze(['Ane','Unai','Leire','Asier','Miren','Aritz','Nerea','Gaizka','Amaia','Eneko','Uxue','Iñigo']);
const interests=freeze(['Lectura','Senderismo','Judo','Música','Cocina','Fotografía']);
const colours=freeze(['gris','azul','granate','beige','marrón','verde']);
const groups=freeze([7,6,6,6].flatMap((n,i)=>Array(n).fill(i)));
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const localId=(sector,suffix)=>sector+'-'+suffix;

function makeSector(index){
 const id='scale-v1-s'+String(index+1).padStart(2,'0');
 const anchor=index%2===0?'home4':'home5';
 const place=(suffix,kind,capacity,xMeters,yMeters)=>freeze({
  id:localId(id,suffix),sector:id,kind,capacity,xMeters,yMeters
 });
 // Coordinates are local to the sector, not legacy renderer coordinates.
 // All edge lengths are authoritative multiples of 80 m for walking.
 const places=freeze([
  place('center','junction',null,0,0),
  place('home-a','home',null,-240,0),place('home-b','home',null,240,0),
  ...[1,2,3,4].map((n,i)=>place('work-'+n,'work',10,[-320,320,-320,320][i],[-160,-160,160,160][i])),
  place('school-1','study',16,-160,-320),place('school-2','study',16,160,-320),
  place('park','social',60,0,320),place('gym','training',50,0,-320)
 ]);
 const buildings=freeze(['a','b'].map(suffix=>{
  const building=localId(id,'b-'+suffix);
  return freeze({id:building,sector:id,place:localId(id,'home-'+suffix),floors:7,
   units:freeze(Array.from({length:28},(_,i)=>freeze({
    id:building+'-'+(i+1),floor:1+Math.floor(i/4),number:1+i%4,capacity:2
   })))});
 }));
 // One link to the old network per sector: no new shortcut between old
 // nodes. Future integration must preserve the baseline graph and routes.
 const edges=freeze([
  freeze([anchor,localId(id,'center'),640+160*Math.floor(index/2)]),
  ...places.slice(1).map(p=>freeze([localId(id,'center'),p.id,p.kind==='home'?240:480]))
 ]);
 const residents=freeze(Array.from({length:sectorSize},(_,i)=>{
  const student=i%2===1,pair=Math.floor(i/2),group=groups[pair];
  const start=[8,9,10,9][group],site=localId(id,'work-'+(group+1));
  const k=index*sectorSize+i,building=buildings[Math.floor(i/25)];
  return freeze({id:localId(id,'npc-'+(i+1)),sector:id,
   name:names[(k*5+index)%names.length],age:student?19+k%8:24+k%35,
   home:building.units[i%25].id,job:student?'Estudiante':'Dependiente',
   ...(student?{studyPlace:localId(id,'school-'+(group<2?1:2)),studyStartHour:start+1,
    partTimeWorkplace:site,partTimeStartHour:start+8}:{workplace:site,workStartHour:start}),
   socialPlace:localId(id,'park'),trainingPlace:localId(id,'gym'),
   weekendPhase:pair%6,interest:interests[(k+index)%interests.length],
   appearance:'Persona con chaqueta '+colours[(k*5+index)%colours.length],
   response:['reserved','steady','warm'][k%3]});
 }));
 return freeze({id,anchor,places,buildings,edges,residents});
}

// Reuse the canonical pure prospective agenda template. Its student shift
// overlay cannot use studentEmploymentWeek yet: the new sites are deliberately
// absent from the live district catalogue. Mirror only that explicit overlay,
// and compare against the real employment policy when registering the sites.
export function plannedScaleWeek(identity){
 const base=prospectiveDistrictWeek(identity);
 if(identity.job!=='Estudiante')return base;
 const start=identity.partTimeStartHour;
 check([16,17,18].includes(start),'SCALE_INVALID_SHIFT');
 const flexible=new Set(['rest','travel','train','social']);
 for(let d=0;d<5;d++){
  const day=base[d];
  check(flexible.has(day[start-1]),'SCALE_PROTECTED_AGENDA');
  day[start-1]='travel';
  for(let h=start;h<start+4;h++){
   check(flexible.has(day[h]),'SCALE_PROTECTED_AGENDA');
   day[h]='work';
  }
 }
 return base;
}
export function createScaleDistrictPlan(targetNpcs){
 check(scaleTargets.includes(targetNpcs),'SCALE_UNSUPPORTED_TARGET');
 const sectors=freeze(Array.from({length:(targetNpcs-baseNpcs)/sectorSize},(_,i)=>makeSector(i)));
 return freeze({version:scalePlanVersion,targetNpcs,baseNpcs,sectors,
  places:freeze(sectors.flatMap(s=>s.places)),buildings:freeze(sectors.flatMap(s=>s.buildings)),
  edges:freeze(sectors.flatMap(s=>s.edges)),residents:freeze(sectors.flatMap(s=>s.residents))});
}

function uniqueMap(rows,code){
 const out=new Map();
 for(const row of rows){
  check(row&&typeof row.id==='string'&&row.id.length>0&&!out.has(row.id),code);
  out.set(row.id,row);
 }
 return out;
}

// Validate finite physical allocation and weekly scheduled capacity before
// any new cohort is registered. This checks assigned capacity, not runtime
// occupancy or actual work completed by the engine.
export function validateScaleDistrictPlan(plan){
 check(plan?.version===scalePlanVersion&&scaleTargets.includes(plan.targetNpcs)&&
  plan.baseNpcs===baseNpcs&&Array.isArray(plan.residents)&&Array.isArray(plan.sectors)&&
  plan.residents.length===plan.targetNpcs-baseNpcs&&plan.sectors.length*sectorSize===plan.residents.length,
  'SCALE_INVALID_PLAN');
 const legacyPlaces=new Set(districtPlaces.map(p=>p.id));
 const legacyBuildings=new Set(districtBuildings.map(b=>b.id));
 const legacyUnits=new Set(districtBuildings.flatMap(b=>b.units.map(u=>u.id)));
 const sectors=uniqueMap(plan.sectors,'SCALE_DUPLICATE_SECTOR');
 const places=uniqueMap(plan.places,'SCALE_DUPLICATE_PLACE');
 const buildings=uniqueMap(plan.buildings,'SCALE_DUPLICATE_BUILDING');
 const residents=uniqueMap(plan.residents,'SCALE_DUPLICATE_RESIDENT');
 const units=new Map(),residential=new Map(),study=new Map(),workers=new Map(),workSlots=new Map();
 const bySector=new Map(),edgesBySector=new Map(),adjacency=new Map();
 const record=(map,id,limit,code)=>{
  const n=(map.get(id)??0)+1;check(n<=limit,code);map.set(id,n);
 };
 for(const p of places.values()){
  check(!legacyPlaces.has(p.id)&&sectors.has(p.sector)&&
   ['junction','home','work','study','social','training'].includes(p.kind)&&
   (['junction','home'].includes(p.kind)?p.capacity===null:Number.isSafeInteger(p.capacity)&&p.capacity>0),
   'SCALE_INVALID_PLACE');
  adjacency.set(p.id,[]);
 }
 for(const b of buildings.values()){
  const p=places.get(b.place);
  check(!legacyBuildings.has(b.id)&&p?.kind==='home'&&p.sector===b.sector&&
   Number.isSafeInteger(b.floors)&&b.floors>0&&b.units.length===b.floors*4,'SCALE_INVALID_BUILDING');
  for(const u of b.units){
   check(typeof u.id==='string'&&!legacyUnits.has(u.id)&&!units.has(u.id)&&
    Number.isSafeInteger(u.capacity)&&u.capacity>0,'SCALE_DUPLICATE_OR_INVALID_UNIT');
   units.set(u.id,{capacity:u.capacity,sector:b.sector,place:b.place});
  }
 }
 const edgeKeys=new Set();
 for(const [a,b,meters] of plan.edges){
  const pa=places.get(a),pb=places.get(b);
  const sector=pa?.sector??pb?.sector,s=sectors.get(sector);
  check(s&&a!==b&&Number.isSafeInteger(meters)&&meters>0&&meters%80===0&&
   ((pa&&pb&&pa.sector===pb.sector)||(!pa&&a===s.anchor&&legacyPlaces.has(a)&&pb)||
    (!pb&&b===s.anchor&&legacyPlaces.has(b)&&pa)),'SCALE_INVALID_EDGE');
  const key=[a,b].sort().join(':');check(!edgeKeys.has(key),'SCALE_DUPLICATE_EDGE');edgeKeys.add(key);
  if(pa)adjacency.get(a).push(b);if(pb)adjacency.get(b).push(a);
  if(!pa||!pb)edgesBySector.set(sector,(edgesBySector.get(sector)??0)+1);
 }
 for(const s of sectors.values()){
  check(legacyPlaces.has(s.anchor)&&edgesBySector.get(s.id)===1,'SCALE_ANCHOR_COUNT');
  const local=[...places.values()].filter(p=>p.sector===s.id);
  const seen=new Set(),pending=[...local.filter(p=>adjacency.get(p.id).includes(s.anchor)).map(p=>p.id)];
  while(pending.length){
   const id=pending.pop();if(seen.has(id))continue;seen.add(id);
   for(const next of adjacency.get(id))if(places.has(next))pending.push(next);
  }
  check(seen.size===local.length,'SCALE_DISCONNECTED_SECTOR');
 }
 const site=(n,id,kind)=>{
  const p=places.get(id);check(p?.kind===kind&&p.sector===n.sector,'SCALE_INVALID_ASSIGNMENT');return p;
 };
 let paidHours=0,studyHours=0;
 for(const n of residents.values()){
  const home=units.get(n.home),student=n.job==='Estudiante';
  check(sectors.has(n.sector)&&home?.sector===n.sector&&
   (student||n.job==='Dependiente'),'SCALE_INVALID_RESIDENT');
  record(residential,n.home,home.capacity,'SCALE_RESIDENCE_CAPACITY');
  record(bySector,n.sector,sectorSize,'SCALE_SECTOR_CAPACITY');
  site(n,n.socialPlace,'social');site(n,n.trainingPlace,'training');
  if(student){
   const p=site(n,n.studyPlace,'study');
   record(study,p.id,p.capacity,'SCALE_STUDY_CAPACITY');
  }
  const work=site(n,student?n.partTimeWorkplace:n.workplace,'work');
  if(!student)record(workers,work.id,work.capacity,'SCALE_WORK_CAPACITY');
  const slots=workSlots.get(work.id)??Array(168).fill(0);workSlots.set(work.id,slots);
  const week=plannedScaleWeek(n);let paid=0,studied=0;
  check(week.length===7&&week.every(day=>day.length===24),'SCALE_INVALID_WEEK');
  for(const [d,day] of week.entries())for(const [h,activity] of day.entries()){
   if(activity==='study')studied++;
   if(activity==='work'){
    paid++;const k=d*24+h;slots[k]++;
    check(slots[k]<=work.capacity,'SCALE_SHIFT_CAPACITY');
   }
  }
  check(paid===(student?20:40)&&studied===(student?20:0),'SCALE_INVALID_HOURS');
  paidHours+=paid;studyHours+=studied;
 }
 check([...sectors.keys()].every(id=>bySector.get(id)===sectorSize),'SCALE_INCOMPLETE_SECTOR');
 return freeze({targetNpcs:plan.targetNpcs,newResidents:residents.size,sectors:sectors.size,
  places:places.size,buildings:buildings.size,dwellings:units.size,occupiedDwellings:residential.size,
  students:[...study.values()].reduce((a,b)=>a+b,0),paidHours,studyHours,
  maxScheduledWorkers:Math.max(0,...[...workSlots.values()].map(s=>Math.max(...s))),
  maxAssignedStudents:Math.max(0,...study.values())});
}

// #151 A: validate allocation against the unchanged legacy district catalogue.
import {districtBuildings,districtPlaces} from './district.mjs';
import {scaleTargets,scalePlanVersion,baseNpcs,sectorSize,plannedScaleWeek} from './scale-district-catalog.mjs';
export {scaleTargets,scalePlanVersion,plannedScaleWeek,createScaleDistrictPlan} from './scale-district-catalog.mjs';
const freeze=Object.freeze;
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};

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

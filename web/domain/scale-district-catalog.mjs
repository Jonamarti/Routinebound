// #151: deterministic prospective catalogue, independent of live district lookup.
import {prospectiveDistrictWeek} from './district-expansion-plan.mjs';
const freeze=Object.freeze;
export const scaleTargets=freeze([100,250,500,1000]);
export const scalePlanVersion=1;
export const baseNpcs=100,sectorSize=50;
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


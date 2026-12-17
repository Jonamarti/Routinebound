// #38 E / #39 E: persistent identity is separate from the player's knowledge.
// Extra identities belong to the granular prototype, not the legacy hourly UI.
import {world} from '../world.mjs';
import {createScaleDistrictPlan} from './scale-district-catalog.mjs';
import {prospectiveDistrictResidents} from './district-expansion-plan.mjs';
export const strangerIds=Object.freeze(['n1','n2']);
const strangers=Object.freeze([
 Object.freeze({id:'n1',name:'Iker',age:28,home:'b01-3',job:'Dependiente',interest:'Senderismo',appearance:'Persona con chaqueta azul',response:'steady'}),
 Object.freeze({id:'n2',name:'Nora',age:23,home:'b01-4',job:'Estudiante',interest:'Judo',appearance:'Persona con mochila verde',response:'reserved'})
]);
// Versioned generated IDs encode an immutable generator contract.
export const generatedIds=Object.freeze(Array.from({length:6},(_,i)=>'g1-'+(i+1)));
const seedV1=2030;
const namesV1=Object.freeze(['Ane','Unai','Leire','Asier','Maialen','Jon','June','Mikel','Irati','Aitor','Oihane','Gorka','Nahia','Ibai','Garazi','Ander']);
const interestsV1=Object.freeze(['Lectura','Senderismo','Judo','Música','Cocina','Fotografía']);
const appearancesV1=Object.freeze(['Persona con abrigo gris','Persona con mochila negra','Persona con sudadera granate','Persona con chaqueta beige','Persona con bolso marrón','Persona con jersey verde']);
function generatedValue(index,salt){
 let n=(seedV1+Math.imul(index+1,0x9e3779b1)+Math.imul(salt+1,0x85ebca6b))>>>0;
 n=Math.imul(n^(n>>>16),0x7feb352d)>>>0;
 n=Math.imul(n^(n>>>15),0x846ca68b)>>>0;
 return (n^(n>>>16))>>>0;
}
const generatedV1=Object.freeze(generatedIds.map((id,i)=>{
 const student=i%2===1;
 return Object.freeze({id,name:namesV1[(seedV1+i*5)%namesV1.length],
  age:student?19+generatedValue(i,0)%7:25+generatedValue(i,0)%31,
  home:'b01-'+(5+i),job:student?'Estudiante':'Dependiente',
  interest:interestsV1[generatedValue(i,1)%interestsV1.length],
  appearance:appearancesV1[i],response:['reserved','steady','warm'][generatedValue(i,2)%3]});
}));
// Second immutable cohort. Keep V1 IDs, seed and catalogue unchanged.
// Workers are assigned to existing job slots, not fabricated employers.
export const districtResidentIds=Object.freeze(Array.from({length:15},(_,i)=>'g2-'+(i+1)));
const namesV2=Object.freeze(['Lucía','Hugo','Ainhoa','Adrián','Miren','Aritz','Nerea','Gaizka','Amaia','Eneko','Uxue','Iñigo','Saioa','Julen','Elene']);
const garmentsV2=Object.freeze(['abrigo','camisa','chaleco']);
const coloursV2=Object.freeze(['azul marino','ocre','blanco','violeta','negro']);
const generatedV2=Object.freeze(districtResidentIds.map((id,i)=>{
 const student=i%2===1;
 return Object.freeze({id,name:namesV2[i],age:student?19+generatedValue(i+6,0)%9:24+generatedValue(i+6,0)%35,
  home:i<5?'b01-'+(11+i):'b02-'+(i-4),
  job:student?'Estudiante':'Dependiente',
  ...(!student?{workplace:i<5?'work':'work2'}:{}),
  interest:interestsV1[generatedValue(i+6,1)%interestsV1.length],
  appearance:'Persona con '+garmentsV2[Math.floor(i/5)]+' '+coloursV2[i%5],
  response:['reserved','steady','warm'][generatedValue(i+6,2)%3]});
}));
// Third immutable cohort: use the feasible L4a roster without changing
// any previous identity or claiming a pre-activation history.
export const cityResidentIds=Object.freeze(Array.from({length:25},(_,i)=>'g3-'+(i+1)));
const namesV3=Object.freeze(['Alaia','Beñat','Izaro','Oier','Laida','Xabier','Olatz','Gilen','Irune','Ekaitz','Naiara','Andoni','Lide','Urko','Zuriñe','Eder','Maddi','Xuban','Ainara','Kepa','Estibaliz','Ibon','Haizea','Markel','Naroa']);
const garmentsV3=Object.freeze(['parka','gabardina','chaqueta vaquera','cazadora','forro polar']);
const coloursV3=Object.freeze(['verde oliva','azul claro','gris oscuro','rojo','marrón']);
const generatedV3=Object.freeze(cityResidentIds.map((id,i)=>{
 const student=i%2===1,site=Math.floor(i/2)%2===0?'work3':'work4';
 return Object.freeze({id,name:namesV3[i],age:student?19+generatedValue(i+21,0)%9:24+generatedValue(i+21,0)%35,
  home:i<10?'b02-'+(11+i):'b03-'+(i-9),
  job:student?'Estudiante':'Dependiente',
  ...(student?{studyPlace:'school2',partTimeWorkplace:site}:{workplace:site}),
  interest:interestsV1[generatedValue(i+21,1)%interestsV1.length],
  appearance:'Persona con '+garmentsV3[Math.floor(i/5)]+' '+coloursV3[i%5],
  response:['reserved','steady','warm'][generatedValue(i+21,2)%3]});
}));
// Fourth immutable cohort: retain the exact validated L6b allocation.
export const urbanResidentIds=Object.freeze(prospectiveDistrictResidents.map(n=>n.id));
const namesV4=Object.freeze(['Aitor','Bihotz','Danel','Edurne','Eneko','Fátima','Gorka','Hegoa','Iban','Jone','Kerman','Lorea','Manex','Nahia','Oihan','Paule','Ruben','Suhar','Teresa','Uxue','Valentín','Xenia','Yago','Zaloa','Abel','Beatriz','César','Diana','Emilio','Fiona','Gabriel','Helena','Isaac','Julia','Koldo','Lidia','Martín','Noelia','Óscar','Patricia','Raúl','Silvia','Teo','Verónica','Ximun','Yolanda','Zigor','Agurtzane','Bittor','Esther']);
const garmentsV4=Object.freeze(['chubasquero','jersey','sudadera','chaqueta de pana','cortavientos']);
const coloursV4=Object.freeze(['turquesa','arena','azul petróleo','verde bosque','burdeos','crema','gris perla','mostaza','teja','azul eléctrico']);
const generatedV4=Object.freeze(prospectiveDistrictResidents.map((n,i)=>Object.freeze({...n,
 name:namesV4[i],age:n.job==='Estudiante'?19+generatedValue(i+46,0)%9:24+generatedValue(i+46,0)%35,
 interest:interestsV1[generatedValue(i+46,1)%interestsV1.length],
 appearance:'Persona con '+garmentsV4[Math.floor(i/10)]+' '+coloursV4[i%10],
 response:['reserved','steady','warm'][generatedValue(i+46,2)%3]})));
const scaleResidents=createScaleDistrictPlan(1000).residents;
export const scaleResidentIds=Object.freeze(scaleResidents.map(n=>n.id));
const scaleResidentSet=new Set(scaleResidentIds);
export const isScaleNpc=id=>scaleResidentSet.has(id);
const identityMap=new Map([...world.npcs,...strangers,...generatedV1,...generatedV2,...generatedV3,...generatedV4,...scaleResidents].map(n=>[n.id,n]));
export const isGeneratedNpc=id=>isScaleNpc(id)||generatedIds.includes(id)||districtResidentIds.includes(id)||cityResidentIds.includes(id)||urbanResidentIds.includes(id);
export const identityDiscoveryMinutes=Object.freeze({name:5,job:15,interest:30});
export const isStranger=id=>strangerIds.includes(id)||isGeneratedNpc(id);
export function npcIdentity(id){return identityMap.get(id)??null;}
export function playerKnowledge(state,id){
 const n=npcIdentity(id);
 if(!n||id==='p')return null;
 if(!isStranger(id))return {id,name:n.name,age:n.age,job:n.job};
 if(!state.population?.actors[id])return null;
 const minutes=state.encounters?.history[id]?.minutes??0,k=identityDiscoveryMinutes;
 if(minutes<k.name)return null;
 return {id,name:n.name,...(minutes>=k.job?{job:n.job}:{}),...(minutes>=k.interest?{interest:n.interest}:{})};
}
// Caller must establish perception before using a stranger's visual
// description. No name before discovery, even during an active encounter.
export function perceivedNpcName(state,id){
 return playerKnowledge(state,id)?.name??npcIdentity(id)?.appearance??'Persona desconocida';
}

import {world} from './world.mjs';
export const activities={
 sleep:{label:'Dormir',place:'home',energy:10,stress:-3},
 eat:{label:'Comer',place:'home',energy:2,satiety:48,hydration:36,cost:3},
 hygiene:{label:'Aseo personal',place:'home',hygiene:55,stress:-2},
 water:{label:'Beber agua',place:null,hydration:50},
 travel:{label:'Desplazamiento',place:null,energy:-2,stress:1},
 study:{label:'Estudiar programación',place:'school',energy:-5,stress:2,skill:'coding'},
 work:{label:'Trabajar',place:'work',energy:-6,stress:3,money:9},
 train:{label:'Entrenar judo',place:'gym',energy:-9,stress:-4,hygiene:-7,skill:'judo'},
 social:{label:'Pasear y socializar',place:'park',energy:-2,stress:-5,skill:'social'},
 rest:{label:'Descansar',place:null,energy:3,stress:-4}
};
const clamp=v=>Math.max(0,Math.min(100,v));
const keys=['coding','judo','social'];
const days=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
export const dayNames=days;
export const dayIndex=hour=>(Math.floor(hour/24)+1)%7; // 1 Jan 2030 is Tuesday
const weekday=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','work','work','work','work','work','work','travel','study','study','travel','train','travel','eat','sleep'];
const weekend=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','social','social','water','travel','eat','rest','rest','travel','train','travel','eat','rest','sleep'];
export function defaultWeek(){return Array.from({length:7},(_,d)=>[...(d<5?weekday:weekend)])}
export function initial(){return {version:2,seed:2030,hour:0,place:'home',money:450,energy:85,satiety:85,hydration:85,hygiene:90,health:100,stress:10,skills:{coding:0,judo:0,social:0},memory:{coding:0,judo:0,social:0},idle:{coding:0,judo:0,social:0},week:defaultWeek(),event:null,seen:[],last:null,log:['2030: comienza tu historia.']}}
export function learn(s,h=1){return clamp(s+(100-s)*(1-Math.exp(-.012*h)))}
export function decay(s,m,idle=0){const floor=Math.min(s,m*.25);const rate=.00006+.0009*Math.exp(-idle/72);return clamp(floor+(s-floor)*Math.exp(-rate))}
export function validRoutine(r){return Array.isArray(r)&&r.length===24&&r.every(a=>Object.hasOwn(activities,a))}
export function validWeek(w){return Array.isArray(w)&&w.length===7&&w.every(validRoutine)}
export function plannedAt(s,h=s.hour){return s.week[dayIndex(h)][h%24]}
function note(s,msg){s.log=[msg,...s.log].slice(0,60)}
function nextDestination(s){for(let h=1;h<=24;h++){const a=activities[plannedAt(s,s.hour+h)];if(a.place)return a.place}return s.place}
function tick(s,id,planned=id,detail=''){
 const a=activities[id];
 const quality=Math.max(.15,Math.min(1,s.energy/45,s.satiety/40,s.hydration/40,s.health/60,1-s.stress/130));
 s.energy=clamp(s.energy+(a.energy||0));
 s.satiety=clamp(s.satiety-3+(a.satiety||0));s.hydration=clamp(s.hydration-2.5+(a.hydration||0));s.hygiene=clamp(s.hygiene-1+(a.hygiene||0));s.stress=clamp(s.stress+(a.stress||0));
 const deficits=[s.energy,s.satiety,s.hydration,s.hygiene].filter(v=>v<15).length;
 s.health=clamp(s.health-(deficits*.4)-(s.stress>90?.2:0)+(deficits===0&&s.stress<70&&id==='sleep'?.35:0));
 s.money+=(a.money||0)-(a.cost||0);
 for(const k of keys){if(a.skill===k){s.skills[k]=learn(s.skills[k],quality*(1+s.memory[k]/200));s.memory[k]=Math.max(s.memory[k],s.skills[k]);s.idle[k]=0}else{s.skills[k]=decay(s.skills[k],s.memory[k],s.idle[k]);s.idle[k]++}}
 s.hour++;s.last={planned,actual:id,detail};
 if(s.hour%24===0){s.money-=12;note(s,'Gastos diarios de vivienda y servicios: 12 €');if(deficits)note(s,'Necesidades críticas: revisa la rutina.')}
 if(a.skill==='coding'&&s.skills.coding>=5&&!s.seen.includes('project')){s.event='project';s.seen.push('project');note(s,'Sara propone colaborar en una aplicación.')}
 if(a.skill==='judo'&&s.skills.judo>=5&&!s.seen.includes('dojo')){s.event='dojo';s.seen.push('dojo');note(s,'El entrenador ofrece una sesión especial.')}
 return s;
}
function travelTo(s,id,planned){if(s.place===id)return tick(s,'rest',planned,'Ya estás en el destino.');s.place=id;note(s,'Desplazamiento: '+world.places.find(p=>p.id===id).name);return tick(s,'travel',planned,'Llegada a '+world.places.find(p=>p.id===id).name)}
export function move(state,id){if(state.event||state.place===id||!world.places.some(p=>p.id===id))return state;return travelTo(structuredClone(state),id,'travel')}
export function step(state,action=plannedAt(state)){
 if(state.event)return state;if(!Object.hasOwn(activities,action))throw Error('activity');
 let s=structuredClone(state),id=action;
 if(action==='travel')return travelTo(s,nextDestination(s),action);
 // Critical thirst and fatigue override demanding tasks; hunger prompts care at home.
 if(s.hydration<12&&id!=='sleep'&&id!=='eat')id='water';
 else if(s.energy<10&&(activities[id].energy||0)<0)id='sleep';
 else if(s.satiety<12&&s.money>=3&&id!=='sleep'&&id!=='eat')id='eat';
 let a=activities[id];
 if(a.cost&&s.money<a.cost){note(s,'No tienes dinero suficiente para comer.');return tick(s,'rest',action,'Comida no asequible.')}
 if(a.place&&s.place!==a.place)return travelTo(s,a.place,action);
 if(id!==action)note(s,'Necesidad urgente: '+a.label+' sustituye a '+activities[action].label);
 return tick(s,id,action,id===action?'':'Cuidado prioritario');
}
export function advance(state,hours){if(!Number.isInteger(hours)||hours<0||hours>87600)throw Error('hours');let s=state;for(let i=0;i<hours&&!s.event;i++)s=step(s);return s}
export function decide(state,accept){if(!state.event)return state;if(accept&&state.money<10)return state;let s=structuredClone(state);if(accept){s.money-=10;let k=s.event==='project'?'coding':'judo';s.skills[k]=learn(s.skills[k],3);s.memory[k]=Math.max(s.memory[k],s.skills[k]);s.idle[k]=0;note(s,'Aceptaste la oportunidad: 10 € invertidos.')}else note(s,'Oportunidad rechazada.');s.event=null;return s}
export function load(raw){
 let s=JSON.parse(raw);
 if(s?.version===1&&validRoutine(s.routine)){const {routine,...old}=s;s={...initial(),...old,version:2,week:Array.from({length:7},()=>[...routine])};note(s,'Partida migrada: tu rutina diaria se conserva los siete días.')}
 const bounded=v=>Number.isFinite(v)&&v>=0&&v<=100;
 if(s?.version!==2||!validWeek(s.week)||!Number.isFinite(s.money)||!Number.isSafeInteger(s.hour)||s.hour<0||!world.places.some(p=>p.id===s.place)||!['energy','satiety','hydration','hygiene','health','stress'].every(k=>bounded(s[k]))||!keys.every(k=>bounded(s.skills?.[k])&&bounded(s.memory?.[k])&&s.memory[k]>=s.skills[k]&&Number.isSafeInteger(s.idle?.[k])&&s.idle[k]>=0)||!Array.isArray(s.log)||!s.log.every(x=>typeof x==='string')||!Array.isArray(s.seen)||!s.seen.every(x=>['project','dojo'].includes(x))||![null,'project','dojo'].includes(s.event)||!(s.last===null||(Object.hasOwn(activities,s.last?.planned)&&Object.hasOwn(activities,s.last?.actual)&&typeof s.last.detail==='string')))throw Error('Invalid save');
 return s;
}

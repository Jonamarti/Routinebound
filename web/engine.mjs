import {world} from './world.mjs';
import {moduleConfig,validateModules,enabled} from './domain/modules.mjs';
import {skillKeys as keys,updateLearning} from './domain/learning.mjs';
import {discoverEvent,resolveEvent,eventIds} from './domain/events.mjs';
import {initialNeeds,validNeeds,learningQuality,advanceNeeds,prioritizeCare} from './domain/needs.mjs';
import {economyRules,validMoney,canAfford,settleHour,migrateLegacyEuros,formatEuros} from './domain/economy.mjs';
export {learn,decay} from './domain/learning.mjs';
export const activities={
 sleep:{label:'Dormir',place:'home',energy:10,stress:-3},
 eat:{label:'Comer',place:'home',energy:2,satiety:48,hydration:36,costCents:economyRules.mealCost},
 hygiene:{label:'Aseo personal',place:'home',hygiene:55,stress:-2},
 water:{label:'Beber agua',place:null,hydration:50},
 travel:{label:'Desplazamiento',place:null,energy:-2,stress:1},
 study:{label:'Estudiar programación',place:'school',energy:-5,stress:2,skill:'coding'},
 work:{label:'Trabajar',place:'work',energy:-6,stress:3,incomeCents:economyRules.hourlyWage},
 train:{label:'Entrenar judo',place:'gym',energy:-9,stress:-4,hygiene:-7,skill:'judo'},
 social:{label:'Pasear y socializar',place:'park',energy:-2,stress:-5,skill:'social'},
 rest:{label:'Descansar',place:null,energy:3,stress:-4}
};
const days=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
export const dayNames=days;
export const dayIndex=hour=>(Math.floor(hour/24)+1)%7; // 1 Jan 2030 is Tuesday
const weekday=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','work','work','work','work','work','work','travel','study','study','travel','train','travel','eat','sleep'];
const weekend=['sleep','sleep','sleep','sleep','sleep','sleep','sleep','sleep','eat','hygiene','travel','social','social','water','travel','eat','rest','rest','travel','train','travel','eat','rest','sleep'];
export function defaultWeek(){return Array.from({length:7},(_,d)=>[...(d<5?weekday:weekend)])}
export function initial(profile='full'){return {version:4,modules:moduleConfig(profile),seed:2030,hour:0,place:'home',moneyCents:economyRules.initialBalance,...initialNeeds(),skills:{coding:0,judo:0,social:0},memory:{coding:0,judo:0,social:0},idle:{coding:0,judo:0,social:0},week:defaultWeek(),event:null,seen:[],last:null,log:['2030: comienza tu historia.']}}
export function validRoutine(r){return Array.isArray(r)&&r.length===24&&r.every(a=>Object.hasOwn(activities,a))}
export function validWeek(w){return Array.isArray(w)&&w.length===7&&w.every(validRoutine)}
export function plannedAt(s,h=s.hour){return s.week[dayIndex(h)][h%24]}
function note(s,msg){s.log=[msg,...s.log].slice(0,60)}
function nextDestination(s){for(let h=1;h<=24;h++){const a=activities[plannedAt(s,s.hour+h)];if(a.place)return a.place}return s.place}
function tick(s,id,planned=id,detail=''){
 const a=activities[id];
 const quality=learningQuality(s);
 const {needs,deficits}=advanceNeeds(s,id,a);
 Object.assign(s,needs);
 s.moneyCents=settleHour(s.moneyCents,id,a,s.hour+1).balance;
 if(enabled(s,'learning'))updateLearning(s,a.skill,quality);
 s.hour++;s.last={planned,actual:id,detail};
 if(s.hour%24===0){note(s,'Gastos diarios de vivienda y servicios: '+formatEuros(economyRules.dailyHousing)+' €');if(deficits)note(s,'Necesidades críticas: revisa la rutina.')}
 if(enabled(s,'events'))discoverEvent(s,a.skill,note);
 return s;
}
function travelTo(s,id,planned){if(s.place===id)return tick(s,'rest',planned,'Ya estás en el destino.');s.place=id;note(s,'Desplazamiento: '+world.places.find(p=>p.id===id).name);return tick(s,'travel',planned,'Llegada a '+world.places.find(p=>p.id===id).name)}
export function move(state,id){if(state.event||state.place===id||!world.places.some(p=>p.id===id))return state;return travelTo(structuredClone(state),id,'travel')}
export function step(state,action=plannedAt(state)){
 if(state.event)return state;if(!Object.hasOwn(activities,action))throw Error('activity');
 let s=structuredClone(state),id=action;
 if(action==='travel')return travelTo(s,nextDestination(s),action);
 // Critical thirst and fatigue override demanding tasks; hunger prompts care at home.
 id=prioritizeCare(s,id,activities[id].energy,canAfford(s.moneyCents,activities.eat.costCents));
 let a=activities[id];
 if(!canAfford(s.moneyCents,a.costCents??'0')){note(s,'No tienes dinero suficiente para comer.');return tick(s,'rest',action,'Comida no asequible.')}
 if(a.place&&s.place!==a.place)return travelTo(s,a.place,action);
 if(id!==action)note(s,'Necesidad urgente: '+a.label+' sustituye a '+activities[action].label);
 return tick(s,id,action,id===action?'':'Cuidado prioritario');
}
export function advance(state,hours){if(!Number.isInteger(hours)||hours<0||hours>87600)throw Error('hours');let s=state;for(let i=0;i<hours&&!s.event;i++)s=step(s);return s}
export function decide(state,accept){return enabled(state,'events')?resolveEvent(state,accept,note):state}
export function load(raw){
 let s=JSON.parse(raw);
 if(s?.version===1&&validRoutine(s.routine)){const {routine,...old}=s;const {moneyCents,...defaults}=initial();s={...defaults,money:450,...old,version:3,modules:moduleConfig(),week:Array.from({length:7},()=>[...routine])};note(s,'Partida migrada: tu rutina diaria se conserva los siete días.')}
 if(s?.version===2){s={...s,version:3,modules:moduleConfig()};}
 if(s?.version===3){if(Object.hasOwn(s,'moneyCents'))throw Error('Ambiguous legacy money');const {money,...old}=s;s={...old,version:4,moneyCents:migrateLegacyEuros(money)};}
 const bounded=v=>Number.isFinite(v)&&v>=0&&v<=100;
 if(s?.version!==4||Object.hasOwn(s,'money')||!validWeek(s.week)||!validMoney(s.moneyCents)||!Number.isSafeInteger(s.hour)||s.hour<0||s.hour>100_000_000||s.seed!==world.seed||!world.places.some(p=>p.id===s.place)||!validNeeds(s)||!keys.every(k=>bounded(s.skills?.[k])&&bounded(s.memory?.[k])&&s.memory[k]>=s.skills[k]&&Number.isSafeInteger(s.idle?.[k])&&s.idle[k]>=0)||!Array.isArray(s.log)||!s.log.every(x=>typeof x==='string')||!Array.isArray(s.seen)||!s.seen.every(x=>eventIds.includes(x))||![null,...eventIds].includes(s.event)||!(s.last===null||(Object.hasOwn(activities,s.last?.planned)&&Object.hasOwn(activities,s.last?.actual)&&typeof s.last.detail==='string')))throw Error('Invalid save');
 validateModules(s.modules);if(new Set(s.seen).size!==s.seen.length||s.event&&!s.seen.includes(s.event))throw Error('Historial de eventos inválido');if(s.event&&!s.modules.events)throw Error('Evento pendiente con módulo desactivado');
 return s;
}

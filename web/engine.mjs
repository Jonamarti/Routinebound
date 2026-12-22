import {advanceDomestic,validateDomestic,domesticActions,planDomestic,hasPreparedMeal} from './domain/domestic.mjs';
import {world} from './world.mjs';
import {moduleConfig,validateModules,enabled} from './domain/modules.mjs';
import {skillKeys as keys,updateLearning} from './domain/learning.mjs';
import {discoverEvent,resolveEvent,eventIds} from './domain/events.mjs';
import {initialNeeds,validNeeds,learningQuality,advanceNeeds} from './domain/needs.mjs';
import {economyRules,validMoney,canAfford,settleHour,migrateLegacyEuros,formatEuros} from './domain/economy.mjs';
export {learn,decay} from './domain/learning.mjs';
import {dayNames,dayIndex,defaultWeek,plannedAt,validRoutine as checkRoutine,validWeek as checkWeek,planAction,validRoutineSchedule,activateScheduledWeek} from './domain/routines.mjs';
import {hourToMinute} from './domain/clock.mjs';
export {dayNames,dayIndex,defaultWeek,plannedAt};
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
export function initial(profile='full'){return {version:6,domestic:null,modules:moduleConfig(profile),seed:2030,hour:0,place:'home',moneyCents:economyRules.initialBalance,...initialNeeds(),skills:{coding:0,judo:0,social:0},memory:{coding:0,judo:0,social:0},idle:{coding:0,judo:0,social:0},week:defaultWeek(),event:null,seen:[],last:null,log:['2030: comienza tu historia.']}}
export function validRoutine(r){return checkRoutine(r,activities)}
export function validWeek(w){return checkWeek(w,activities)}
function note(s,msg){s.log=[msg,...s.log].slice(0,60)}
// Hourly activities settle atomically. Never replace the old calendar
// before its last action/receipts and any resulting decision are settled.
function readyHourlySchedule(s){
 const q=s.routineSchedule;
 return q&&hourToMinute(s.hour)>=q.at&&!s.event?activateScheduledWeek(s):s;
}
function tick(s,id,planned=id,detail='',activity=activities[id]){
 const a=activity;
 const quality=learningQuality(s);
 const {needs,deficits}=advanceNeeds(s,id,a);
 Object.assign(s,needs);
 s.moneyCents=settleHour(s.moneyCents,id,a,s.hour+1).balance;
 if(enabled(s,'learning'))updateLearning(s,a.skill,quality);
 s.hour++;if(s.domestic!==null)s.domestic=advanceDomestic(s.domestic,s.hour).domestic;s.last={planned,actual:id,detail};
 if(s.hour%24===0){note(s,'Gastos diarios de vivienda y servicios: '+formatEuros(economyRules.dailyHousing)+' €');if(deficits)note(s,'Necesidades críticas: revisa la rutina.')}
 if(enabled(s,'events'))discoverEvent(s,a.skill,note);
 return readyHourlySchedule(s);
}
function travelTo(s,id,planned){if(s.place===id)return tick(s,'rest',planned,'Ya estás en el destino.');s.place=id;note(s,'Desplazamiento: '+world.places.find(p=>p.id===id).name);return tick(s,'travel',planned,'Llegada a '+world.places.find(p=>p.id===id).name)}
export function move(state,id){if(state.event||state.place===id||!world.places.some(p=>p.id===id))return state;return travelTo(structuredClone(state),id,'travel')}
export function step(state,action=plannedAt(state)){
 const canPay=cost=>canAfford(state.moneyCents,cost);
 const plan=planAction(state,action,activities,canPay,state.domestic===null?undefined:()=>hasPreparedMeal(state.domestic,state.hour));
 if(plan.kind==='blocked')return state;
 const s=structuredClone(state);
 if(plan.kind==='travel')return travelTo(s,plan.destination,plan.planned);
 if(plan.reason==='unaffordable'){
  const detail=s.domestic===null?'Comida no asequible.':'No hay raciones preparadas.';
  note(s,s.domestic===null?'No tienes dinero suficiente para comer.':detail);
  return tick(s,plan.actual,plan.planned,detail);
 }
 if(plan.reason==='urgent_care')note(s,'Necesidad urgente: '+activities[plan.actual].label+' sustituye a '+activities[plan.planned].label);
 if(plan.actual==='eat'&&s.domestic!==null){
  const food=planDomestic(s.domestic,{type:'domestic.eat'},s.hour,s.place);s.domestic=food.domestic;
  return tick(s,'eat',plan.planned,plan.reason==='urgent_care'?'Cuidado prioritario':'Ración preparada',food.activity);
 }
 return tick(s,plan.actual,plan.planned,plan.reason==='urgent_care'?'Cuidado prioritario':'');
}
export function executeDomesticHour(state,command){
 if(state.event)throw Object.assign(new Error('EVENT_PENDING'),{code:'EVENT_PENDING'});
 const plan=planDomestic(state.domestic,command,state.hour,state.place);
 const s=structuredClone(state);s.domestic=plan.domestic;
 return tick(s,command.type,command.type,'',plan.activity);
}
export function advance(state,hours){if(!Number.isInteger(hours)||hours<0||hours>87600)throw Error('hours');let s=state;for(let i=0;i<hours&&!s.event;i++)s=step(s);return s}
export function decide(state,accept){return enabled(state,'events')?readyHourlySchedule(resolveEvent(state,accept,note)):state}
export function load(raw){
 let s=JSON.parse(raw);
 if(s?.version===1&&validRoutine(s.routine)){const {routine,...old}=s;const {moneyCents,domestic,...defaults}=initial();s={...defaults,money:450,...old,version:3,modules:moduleConfig(),week:Array.from({length:7},()=>[...routine])};note(s,'Partida migrada: tu rutina diaria se conserva los siete días.')}
 if(s?.version===2){s={...s,version:3,modules:moduleConfig()};}
 if(s?.version===3){if(Object.hasOwn(s,'moneyCents'))throw Error('Ambiguous legacy money');const {money,...old}=s;s={...old,version:4,moneyCents:migrateLegacyEuros(money)};}
 if(s?.version===4){if(Object.hasOwn(s,'domestic'))throw Error('Ambiguous legacy inventory');s={...s,version:5,domestic:null};}
 if(s?.version===5){
  if(!Object.hasOwn(s,'domestic'))throw Error('Missing legacy inventory');
  if(s.domestic!==null){if(!s.domestic||typeof s.domestic!=='object'||Object.hasOwn(s.domestic,'cooked')||Object.hasOwn(s.domestic,'eaten'))throw Error('Ambiguous legacy food account');s={...s,domestic:{...s.domestic,cooked:0,eaten:0}};}
  s={...s,version:6};
 }
 const bounded=v=>Number.isFinite(v)&&v>=0&&v<=100;
 if(s?.version!==6||Object.hasOwn(s,'money')||!validWeek(s.week)||!validMoney(s.moneyCents)||!Number.isSafeInteger(s.hour)||s.hour<0||s.hour>100_000_000||s.seed!==world.seed||!world.places.some(p=>p.id===s.place)||!validNeeds(s)||!keys.every(k=>bounded(s.skills?.[k])&&bounded(s.memory?.[k])&&s.memory[k]>=s.skills[k]&&Number.isSafeInteger(s.idle?.[k])&&s.idle[k]>=0)||!Array.isArray(s.log)||!s.log.every(x=>typeof x==='string')||!Array.isArray(s.seen)||!s.seen.every(x=>eventIds.includes(x))||![null,...eventIds].includes(s.event)||!(s.last===null||((Object.hasOwn(activities,s.last?.planned)||Object.hasOwn(domesticActions,s.last?.planned))&&(Object.hasOwn(activities,s.last?.actual)||Object.hasOwn(domesticActions,s.last?.actual))&&typeof s.last.detail==='string')))throw Error('Invalid save');
 // Due, unblocked schedules cannot be emitted by the hourly engine:
 // the final hour or event resolution already consumes them.
 if(Object.hasOwn(s,'routineSchedule')){
  const q=s.routineSchedule,now=hourToMinute(s.hour);
  if(!validRoutineSchedule(q,now,activities)||q.createdAt%60!==0||
   (q.at<=now&&s.event===null))throw Error('INVALID_ROUTINE_SCHEDULE');
 }
 if(s.domestic!==null)validateDomestic(s.domestic,s.hour);
 validateModules(s.modules);if(new Set(s.seen).size!==s.seen.length||s.event&&!s.seen.includes(s.event))throw Error('Historial de eventos inválido');if(s.event&&!s.modules.events)throw Error('Evento pendiente con módulo desactivado');
 return s;
}

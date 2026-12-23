import {menuSummary} from '../domain/menu.mjs';
import {planProvision,executeProvision} from '../application/provisioning.mjs';
import {initializeDomestic} from '../domain/domestic.mjs';
import {initial} from '../engine.mjs';
import {assertState,executeCommand} from '../application/commands.mjs';
import {world,validateWorld} from '../world.mjs';
import {moduleConfig,moduleStatus,configure,setModule,profiles} from '../domain/modules.mjs';
export const toolkitVersion='0.2.0';
export const gameVersion='0.2.8';
export const normalKey='routinebound-v1';
export const debugKey='routinebound-debug-v1';
export const storageKey=enabled=>enabled?debugKey:normalKey;
export const moneyLimitCents='100000000000000000';
import {needKeys as needs,restoredNeeds} from '../domain/needs.mjs';
import {validMoney,checkedAdd,parseEuros,formatEuros} from '../domain/economy.mjs';
const labels={energy:'Energía',satiety:'Saciedad',hydration:'Hidratación',hygiene:'Higiene',health:'Salud',stress:'Estrés',coding:'Programación',judo:'Judo',social:'Habilidades sociales'};
const clone=structuredClone;
function requireValue(ok,msg){if(!ok)throw Error(msg)}
function number(raw,min,max,integer=false){requireValue(typeof raw==='string'&&/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw),'Número inválido; usa punto decimal y sin separadores.');const n=Number(raw);requireValue(Number.isFinite(n)&&n>=min&&n<=max&&(!integer||Number.isSafeInteger(n)),'Valor fuera del rango permitido: '+min+' a '+max);return n}
function enumValue(raw,choices){requireValue(choices.includes(raw),'Valor desconocido. Opciones: '+choices.join(', '));return raw}
function duration(raw){const m=/^(\d+)([hdw]?)$/.exec(raw);requireValue(m,'Duración: 12h, 7d o 2w');const n=Number(m[1])*({h:1,d:24,w:168,'':1}[m[2]]);requireValue(Number.isSafeInteger(n)&&n>=1&&n<=8760,'Duración máxima: 8760 horas');return n}
function snapshotName(raw){requireValue(/^[A-Za-z0-9_-]{1,32}$/.test(raw),'Nombre de snapshot: 1–32 letras, números, guiones');return raw}
export function validate(state){assertState(state);validateWorld(world);return true}
export function inspectorFields(s){return [{label:'Saldo (€)',value:formatEuros(s.moneyCents,'.'),inputMode:'decimal',command:'money.set'},...needs.map(k=>({label:labels[k],value:s[k],min:0,max:100,step:.1,command:'needs.set '+k})),...Object.keys(s.skills).map(k=>({label:labels[k]||k,value:s.skills[k],min:0,max:100,step:.1,command:'skill.set '+k}))]}
const read=(help,argc,fn)=>({help,argc,kind:'read',fn});
const edit=(help,argc,fn)=>({help,argc,kind:'edit',fn});
const control=(help,argc,fn)=>({help,argc,kind:'control',fn});
function setSkill(s,k,v){enumValue(k,Object.keys(s.skills));s.skills[k]=v;s.memory[k]=Math.max(s.memory[k],v);s.idle[k]=0}
function setMoney(s,v){requireValue(validMoney(v)&&BigInt(v)>=-BigInt(moneyLimitCents)&&BigInt(v)<=BigInt(moneyLimitCents),'Saldo fuera del límite de depuración');s.moneyCents=v}
function debugMoney(raw){const cents=parseEuros(raw);requireValue(BigInt(cents)>=-BigInt(moneyLimitCents)&&BigInt(cents)<=BigInt(moneyLimitCents),'Importe fuera del límite de depuración');return cents}
function restoreNeeds(s){Object.assign(s,restoredNeeds())}
const scenarios=new Map([
 ['reference',()=>initial()],
 ['domestic',()=>{const s=initial('basic');s.domestic=initializeDomestic(s.hour);return s}],
 ['rich',()=>{const s=initial();setMoney(s,parseEuros('999000000000000'));return s}],
 ['expert',()=>{const s=initial();for(const k of Object.keys(s.skills))setSkill(s,k,100);return s}],
 ['survival',()=>{const s=initial();s.moneyCents='0';s.energy=8;s.satiety=4;s.hydration=5;s.hygiene=15;s.health=20;s.stress=90;return s}]
]);
export function createDebug({getState,commit,commitRoutine=commit,pause=()=>{},setSpeed=()=>{},getTrace=()=>[],appendTrace=()=>{},
 listRoutines=()=>[],getRoutineWeek=()=>{throw Error('ROUTINE_TEMPLATE_NOT_FOUND');},
 getRoutineTemplate=id=>{const item=listRoutines().find(entry=>entry.id===id);requireValue(item,'ROUTINE_TEMPLATE_NOT_FOUND');return {name:item.name,week:getRoutineWeek(id)};}}){
 const history=[],undo=[],snapshots=new Map();
 let pendingTrace=[],pendingResult=null;
 function normalCommand(s,command){const r=executeCommand(s,command);requireValue(r.ok,r.code+': '+(r.error||'command failed'));pendingTrace=r.trace;return r.state}
 function provisionOptions([target,budget]){return {targetPortions:number(target,1,4,true),budgetCents:parseEuros(budget)}}
 const commands=new Map([
 ['module.list',read('Módulos, dependencias y estado',0,s=>moduleStatus(s))],
 ['module.set',edit('module.set <learning|events> <on|off>',2,(s,[id,value])=>setModule(s,id,enumValue(value,['on','off'])==='on'))],
 ['profile.list',read('Perfiles de laboratorio disponibles',0,()=>Object.keys(profiles))],
 ['profile.set',edit('profile.set <full|learning|basic>',1,(s,[name])=>configure(s,moduleConfig(name)))],
 ['help',read('Lista de comandos y argumentos',0,()=>listCommands())],
 ['trace.list',read('Últimas acciones ordinarias de esta sesión',0,()=>getTrace())],
 ['menu.inspect',read('Configuración y gasto semanal',0,s=>s.domestic?.menu?menuSummary(s.domestic.menu,s.hour):null)],
 ['menu.configure',edit('menu.configure <manual|automatic> <euros/semana> <raciones L,M,X,J,V,S,D>',3,(s,[mode,budget,targets])=>normalCommand(s,{type:'menu.configure',mode,budgetCents:parseEuros(budget),dailyTargets:targets.split(',').map(n=>number(n,1,4,true))}))],
 ['domestic.quote',read('domestic.quote <raciones 1–4> <presupuesto euros>',2,(s,args)=>planProvision(s,provisionOptions(args)))],
 ['domestic.provision',edit('domestic.provision <raciones 1–4> <presupuesto euros>',2,(s,args)=>{const r=executeProvision(s,provisionOptions(args));pendingTrace=r.trace;pendingResult={status:r.status,reason:r.reason,purchaseCents:r.purchaseCents,projectedHours:r.plan.projectedHours};return r.state})],
 ['domestic.inspect',read('Inventario doméstico de laboratorio',0,s=>s.domestic)],
 ['domestic.buy',edit('domestic.buy <rice|vegetables> <cantidad>',2,(s,[product,n])=>normalCommand(s,{type:'domestic.buy',product,quantity:number(n,1,100,true)}))],
 ['domestic.cook',edit('domestic.cook <rice-vegetables> <raciones 1–4>',2,(s,[recipe,n])=>normalCommand(s,{type:'domestic.cook',recipe,quantity:number(n,1,4,true)}))],
 ['domestic.eat',edit('Consumir una ración preparada en casa',0,s=>normalCommand(s,{type:'domestic.eat'}))],
 ['domestic.store',edit('domestic.store <rice|vegetables> <cantidad>',2,(s,[product,n])=>normalCommand(s,{type:'domestic.store',product,quantity:number(n,1,100,true)}))],
 ['routine.list',read('Listar ID y nombre de las plantillas de depuración',0,()=>listRoutines())],
 ['routine.applyWeek',edit('routine.applyWeek <id de plantilla de depuración>',1,(s,[id])=>normalCommand(s,{type:'routine.applyWeek',
  week:getRoutineWeek(id),expectedWeek:clone(s.week),expectedHour:s.hour}))],
 ['routine.inspectSchedule',read('Consultar programación pendiente de la partida de depuración',0,s=>s.routineSchedule??null)],
 ['routine.scheduleWeek',edit('routine.scheduleWeek <id de plantilla de depuración>',1,(s,[id])=>{
  const item=getRoutineTemplate(id);
  return normalCommand(s,{type:'routine.scheduleWeek',name:item.name,week:item.week,expectedWeek:clone(s.week),expectedHour:s.hour});
 })],
 ['routine.cancelScheduledWeek',edit('Cancelar la programación pendiente',0,s=>{
  const q=s.routineSchedule;requireValue(q,'NO_ROUTINE_SCHEDULE');
  return normalCommand(s,{type:'routine.cancelScheduledWeek',expectedAt:q.at,expectedCreatedAt:q.createdAt,expectedName:q.name,expectedWeek:clone(q.week)});
 })],
 ['state.get',read('Copia completa del estado',0,s=>s)],
 ['money.set',edit('money.set <euros con 0–2 decimales>',1,(s,[n])=>{setMoney(s,debugMoney(n));return s})],
 ['money.add',edit('money.add <euros con 0–2 decimales>',1,(s,[n])=>{setMoney(s,checkedAdd(s.moneyCents,debugMoney(n)));return s})],
 ['skill.set',edit('skill.set <coding|judo|social> <0–100>',2,(s,[k,n])=>{setSkill(s,k,number(n,0,100));return s})],
 ['skill.maxall',edit('Maximizar habilidades existentes',0,s=>{for(const k of Object.keys(s.skills))setSkill(s,k,100);return s})],
 ['needs.set',edit('needs.set <energy|satiety|hydration|hygiene|health|stress> <0–100>',2,(s,[k,n])=>{s[enumValue(k,needs)]=number(n,0,100);return s})],
 ['needs.restore',edit('Restaurar necesidades y eliminar estrés',0,s=>{restoreNeeds(s);return s})],
 ['time.pause',control('Pausar el avance automático',0,()=> 'Simulación pausada')],
 ['time.speed',control('time.speed <1–100>: velocidad al reanudar',1,(_,[n])=>{const speed=number(n,1,100,true);setSpeed(speed);return 'Velocidad x'+speed+' al reanudar'})],
 ['time.advance',edit('time.advance <12h|7d|2w> (máx. 1 año; se detiene ante eventos)',1,(s,[n])=>normalCommand(s,{type:'advance',hours:duration(n)}))],
 ['player.teleport',edit('player.teleport <home|work|park|gym|school>',1,(s,[id])=>{s.place=enumValue(id,world.places.map(p=>p.id));return s})],
 ['event.resolve',edit('event.resolve <accept|reject>',1,(s,[choice])=>{enumValue(choice,['accept','reject']);requireValue(s.event!==null,'No hay evento pendiente');return normalCommand(s,{type:'event.resolve',accept:choice==='accept'})})],
 ['world.validate',read('Validar estado y mundo de referencia',0,s=>{validate(s);return 'Estado y mundo válidos'})],
 ['snapshot.save',control('snapshot.save <nombre> (máx. 10)',1,(s,[name])=>{snapshotName(name);requireValue(snapshots.has(name)||snapshots.size<10,'Límite de snapshots alcanzado');snapshots.set(name,clone(s));return 'Snapshot guardado: '+name})],
 ['snapshot.list',read('Listar snapshots de esta sesión',0,()=>[...snapshots.keys()])],
 ['snapshot.load',edit('snapshot.load <nombre>',1,(_,[name])=>{requireValue(snapshots.has(name),'Snapshot no encontrado');return clone(snapshots.get(name))})],
 ['debug.undo',{help:'Deshacer la última modificación de depuración',argc:0,kind:'undo'}],
 ['scenario.list',read('Listar escenarios de prueba',0,()=>[...scenarios.keys()])],
 ['scenario.load',edit('scenario.load <reference|rich|expert|survival|domestic>',1,(_,[name])=>{requireValue(scenarios.has(name),'Escenario desconocido');return scenarios.get(name)()})]
 ]);
 function listCommands(){return [...commands].map(([name,v])=>({name,help:v.help,kind:v.kind}))}
 function getSnapshot(){return clone(getState())}
 function record(entry){history.push(clone(entry));if(history.length>100)history.shift()}
 function execute(line){
  let before;pendingTrace=[];pendingResult=null;
  try{
   requireValue(typeof line==='string'&&line.length<=256&&line.trim().length>0,'Comando vacío o demasiado largo');
   const [name,...args]=line.trim().split(/\s+/);const def=commands.get(name);
   requireValue(!!def,'Comando desconocido: '+name+' (help)');
   requireValue(args.length===def.argc,'Uso: '+def.help);
   before=getSnapshot();validate(before);
   let result;
   if(def.kind==='read')result=def.fn(before,args);
   else {
    pause();
    if(def.kind==='control')result=def.fn(before,args);
    else if(def.kind==='undo'){
     requireValue(undo.length>0,'No hay modificaciones para deshacer');const next=clone(undo.at(-1));validate(next);commit(next);undo.pop();result='Cambio deshecho';
    }else{
     const next=def.fn(clone(before),args);validate(next);
     if(!pendingResult||pendingTrace.length){(['routine.applyWeek','routine.scheduleWeek','routine.cancelScheduledWeek'].includes(name)?commitRoutine:commit)(clone(next));appendTrace(pendingTrace);undo.push(before);if(undo.length>20)undo.shift();}
     result={hour:next.hour,advancedHours:next.hour-before.hour,moneyCents:next.moneyCents,event:next.event,...(pendingResult??{})};
    }
   }
   const entry={command:line,hour:before.hour,ok:true,result};
   // Do not store repeated full-state read results in history.
   record({...entry,result:['state.get','trace.list','domestic.inspect'].includes(name)?'snapshot read':result});return clone(entry);
  }catch(e){const entry={command:typeof line==='string'?line.slice(0,256):'(invalid)',hour:before?.hour??null,ok:false,error:String(e.message||e)};record(entry);return entry}
 }
 function report(){return {toolkitVersion,gameVersion,worldVersion:world.version,seed:world.seed,state:getSnapshot(),history:clone(history),trace:clone(getTrace()),snapshots:[...snapshots.keys()],validation:(()=>{try{validate(getSnapshot());return {ok:true}}catch(e){return {ok:false,error:e.message}}})()}}
 return Object.freeze({execute,getState:getSnapshot,listCommands,validate:()=>validate(getSnapshot()),report,history:()=>clone(history),inspector:()=>inspectorFields(getSnapshot()),modules:()=>moduleStatus(getSnapshot())});
}
export function runScenario(commands,start=initial()){
 requireValue(Array.isArray(commands)&&commands.length<=100,'Máximo 100 comandos');
 let state=clone(start);validate(state);const api=createDebug({getState:()=>state,commit:next=>{state=next}});
 const results=[];for(const command of commands){const r=api.execute(command);results.push(r);if(!r.ok)break}
 return {ok:results.every(r=>r.ok),results,state:api.getState()};
}

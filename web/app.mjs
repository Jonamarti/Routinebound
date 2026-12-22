import {domesticActions,hasPreparedMeal} from './domain/domestic.mjs';
import {initialCamera,zoomCamera,panCamera,centerCamera,cameraTransform} from './ui/map-camera.mjs';
import {mountMapGestures} from './ui/map-gestures.mjs';
import {world} from './world.mjs';
import {initial,activities,load,dayNames,dayIndex,plannedAt} from './engine.mjs';
import {executeCommand,createTraceBuffer} from './application/commands.mjs';
import {hourToMinute} from './domain/clock.mjs';
import {createMinuteTemplateLibrary,hourlyTemplatePrefix,hourlyDebugTemplatePrefix} from './application/routine-templates.mjs';
import {mountMinuteTemplateLibrary} from './ui/minute-template-library.mjs';
import {needKeys} from './domain/needs.mjs';
import {economyRules,canAfford,formatEuros} from './domain/economy.mjs';
const debugMode=new URLSearchParams(location.search).get('debug')==='1';
const saveKey=debugMode?'routinebound-debug-v1':'routinebound-v1';
const traces=createTraceBuffer();
let s=initial(),timer=null,editDay=dayIndex(0),saveWarning='',speed=1,refreshDebug=()=>{},commandWarning='',routineRevision=0,expectedStoredRaw,routineNotice='';
try{const raw=localStorage.getItem(saveKey);if(raw)s=load(raw);expectedStoredRaw=raw;editDay=dayIndex(s.hour)}catch{saveWarning='No se pudo cargar la partida anterior. No se sobrescribirá hasta que avances o guardes una rutina.'}
const $=id=>document.getElementById(id);
const views=['world','profile','contacts','routine','economy','journal','settings'];
let activeView='world',activeContact=null,camera=initialCamera(),selectedPlace=s.place;
const needLabels={energy:'Energía',satiety:'Saciedad',hydration:'Hidratación',hygiene:'Higiene',health:'Salud',stress:'Estrés'};
const criticalNeed=k=>k==='stress'?s[k]>75:s[k]<25;
function showView(view){if(!views.includes(view))return;activeView=view;for(const id of views){$('view-'+id).hidden=id!==view;const tab=$('tab-'+id);if(id===view)tab.setAttribute('aria-current','page');else tab.removeAttribute('aria-current')}renderView()}
for(const view of views)$('tab-'+view).onclick=()=>showView(view);
const el=(tag,text,cls)=>{let n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
function btn(text,fn,disabled=false){let b=el('button',text);b.disabled=disabled;b.onclick=fn;return b}
function updateCamera(){
 const scene=$('map-scene');scene.style.transform=cameraTransform(camera);$('map').setAttribute('data-detail',camera.zoom>=2?'near':'district');
 $('map-zoom').textContent=Math.round(camera.zoom*100)+' %';
 $('map-plus').disabled=camera.zoom>=3;$('map-minus').disabled=camera.zoom<=1;
 for(const id of ['map-up','map-down','map-left','map-right'])$(id).disabled=camera.zoom===1;
 for(const marker of scene.children)marker.style.transform='translate(-50%, -50%) scale('+1/camera.zoom+')';
}
$('map-plus').onclick=()=>{camera=zoomCamera(camera,.5);updateCamera()};
$('map-minus').onclick=()=>{camera=zoomCamera(camera,-.5);updateCamera()};
$('map-center').onclick=()=>{camera=centerCamera(camera,world.places.find(p=>p.id===s.place));updateCamera()};
for(const [id,dx,dy] of [['map-up',0,20],['map-down',0,-20],['map-left',20,0],['map-right',-20,0]])$(id).onclick=()=>{camera=panCamera(camera,dx,dy);updateCamera()};
for(const p of world.places){const option=el('option',p.name);option.value=p.id;$('destination').append(option)}
function renderSelectedPlace(){
 const p=world.places.find(p=>p.id===selectedPlace);
 $('destination').value=p.id;
 $('selected-name').textContent=p.name;
 $('selected-description').textContent=p.description;
 const facts=[];
 if(p.id==='home'&&world.building)facts.push(world.building.floors+' plantas · '+world.building.units.length+' viviendas · '+world.building.shops.length+' locales');
 $('selected-facts').textContent=facts.join(' · ');
 $('go-destination').disabled=!!s.event||p.id===s.place;
 $('go-destination').textContent=p.id===s.place?'Ya estás aquí':'Ir al lugar';
 for(const place of world.places){const b=$('place-'+place.id);if(!b)continue;b.className=(place.id===s.place?'current ':'')+(place.id===selectedPlace?'selected-place':'');b.setAttribute('aria-pressed',String(place.id===selectedPlace))}
}
function selectPlace(id){if(!world.places.some(p=>p.id===id))return;selectedPlace=id;renderSelectedPlace()}
$('destination').onchange=()=>selectPlace($('destination').value);
$('go-destination').onclick=()=>{if(!s.event&&selectedPlace!==s.place)run({type:'move',id:selectedPlace})};
mountMapGestures($('map'),{surface:$('map-scene'),getCamera:()=>camera,setCamera:next=>{camera=next;updateCamera()}});
$('view-agenda').onclick=()=>showView('routine');
function renderNeeds(target){
 const rows=needKeys.map(k=>{const n=needLabels[k],row=el('div',n+' '+Math.round(s[k])+'%','row'),p=document.createElement('progress');p.max=100;p.value=s[k];p.setAttribute('aria-label',n);if(criticalNeed(k))row.classList.add('critical');row.append(p);return row});
 $(target).replaceChildren(...rows);
}
function upcoming(){
 const entries=[];let previous=null;
 for(let offset=0;offset<168&&entries.length<3;offset++){
  const h=s.hour+offset,id=plannedAt({...s,hour:h});if(id===previous)continue;previous=id;
  const time=String(h%24).padStart(2,'0')+':00',prefix=offset===0?'Ahora (plan) · ':Math.floor(h/24)!==Math.floor(s.hour/24)?dayNames[dayIndex(h)]+' '+time+' · ':time+' · ';
  entries.push(el('li',prefix+activities[id].label));
 }
 $('world-next').replaceChildren(...entries);
}
function contactRelation(player,npc){return player.parents.includes(npc.id)?'Familia':player.friends.includes(npc.id)?'Amistad':'Conocido'}
function renderContacts(){
 const player=world.npcs.find(n=>n.id==='p'), known=world.npcs.filter(n=>player.parents.includes(n.id)||player.friends.includes(n.id));
 const selected=known.find(n=>n.id===activeContact);
 $('contacts').hidden=!!selected;$('contact-detail').hidden=!selected;
 if(!selected){
  // The reference fixture contains already known contacts, not a discovery system.
  // Build once when the list is shown; preserve focus while time advances.
  if(!$('contacts').children.length)for(const npc of known){
   const b=btn(npc.name,()=>{activeContact=npc.id;renderContacts();$('contact-back').focus()});
   b.id='contact-'+npc.id;b.className='contact-card';b.append(el('small',contactRelation(player,npc)));$('contacts').append(b)
  }
  return
 }
 const info=$('contact-info');info.replaceChildren(el('h3',selected.name),el('p',contactRelation(player,selected)),el('p',selected.age+' años · '+selected.job),el('p','Intereses, horarios y otros datos: todavía no disponibles en el prototipo.'));
}
$('contact-back').onclick=()=>{const id=activeContact;activeContact=null;renderContacts();$('contact-'+id)?.focus()};
function save(){try{const raw=JSON.stringify(s);localStorage.setItem(saveKey,raw);expectedStoredRaw=raw;saveWarning=''}catch{saveWarning='No se pudo guardar localmente.'}}
function commitRoutineState(next){
 const error=code=>Object.assign(new Error(code),{code});
 let raw;
 try{raw=localStorage.getItem(saveKey);}catch{throw error('ROUTINE_STORAGE_FAILED');}
 if(expectedStoredRaw===undefined||raw!==expectedStoredRaw)throw error('STALE_STORAGE');
 const bytes=JSON.stringify(next);
 try{localStorage.setItem(saveKey,bytes);}catch{throw error('ROUTINE_STORAGE_FAILED');}
 s=next;expectedStoredRaw=bytes;routineRevision++;saveWarning='';commandWarning='';routineNotice='';
}
function pause(){if(timer){clearInterval(timer);timer=null}$('auto').textContent='▶ Auto';$('auto').setAttribute('aria-pressed','false')}
function run(command,manual=true){if(manual)pause();const result=executeCommand(s,command);if(!result.ok){pause();commandWarning=result.code+(result.attemptedHour===null?'':' · hora '+result.attemptedHour);render();return result}commandWarning='';s=result.state;routineRevision++;const activation=result.trace.find(t=>t.routineActivation)?.routineActivation;if(activation)routineNotice='Se aplicó «'+activation.name+'» a la rutina activa.';traces.append(result.trace);save();render();return result}
function render(){
 const date=new Date(Date.UTC(2030,0,1)+s.hour*3600000);
 let g=el('div','','stats');for(const [k,v] of [['Fecha',date.toISOString().slice(0,10)],['Hora',dayNames[dayIndex(s.hour)]+' '+String(s.hour%24).padStart(2,'0')+':00'],['Saldo',formatEuros(s.moneyCents)+' €']]){let n=el('div',k,'stat');n.append(el('strong',v));g.append(n)}$('stats').replaceChildren(g);
 const critical=needKeys.filter(criticalNeed).map(k=>needLabels[k]+': '+Math.round(s[k])+'%');
 const urgent=$('urgent'), urgentText=critical.length?'Atención · '+critical.join(' · '):'';urgent.hidden=!critical.length;if(urgent.textContent!==urgentText)urgent.textContent=urgentText;
 $('last').textContent=s.last?'Última acción: '+(activities[s.last.actual]??domesticActions[s.last.actual]).label+(s.last.detail?' · '+s.last.detail:''):'Tu historia comienza en casa.';
 $('warning').textContent=[saveWarning,commandWarning].filter(Boolean).join(' · ');
 $('event').replaceChildren();if(s.event){pause();let e=el('div',(s.event==='project'?'Sara propone un proyecto.':'Sesión especial de judo.')+' ¿Invertir '+formatEuros(economyRules.opportunityCost)+' €?','event');e.append(document.createElement('br'),btn('Aceptar',()=>run({type:'event.resolve',accept:true}),!canAfford(s.moneyCents,economyRules.opportunityCost)),btn('Rechazar',()=>run({type:'event.resolve',accept:false})));$('event').append(e)}
 $('hour').disabled=$('day').disabled=$('week').disabled=$('auto').disabled=!!s.event;
 renderRoutineSchedule();renderView();refreshDebug();
}
function renderView(){
 const focused=document.activeElement?.id;
 if(activeView==='profile'){
 const player=world.npcs.find(n=>n.id==='p');
 $('player-profile').replaceChildren(el('p',player.name+' · '+player.age+' años · '+player.job),el('p','Familia: '+world.npcs.filter(n=>player.parents.includes(n.id)).map(n=>n.name).join(', ')),el('p','Intereses e historia personal: todavía no disponibles en el prototipo.'));
 renderNeeds('needs');
 $('skills').replaceChildren();for(const [k,n] of Object.entries({coding:'Programación',judo:'Judo',social:'Social'})){let row=el('div',n+' '+s.skills[k].toFixed(1),'row'),p=document.createElement('progress');p.max=100;p.value=s.skills[k];p.setAttribute('aria-label',n);row.append(p);$('skills').append(row)}

 }else if(activeView==='world'){
 const scene=$('map-scene');if(!scene.children.length)for(const p of world.places){const b=btn(p.icon+' '+p.name,()=>selectPlace(p.id));b.id='place-'+p.id;b.style.left=p.x+'%';b.style.top=p.y+'%';scene.append(b)}
 for(const p of world.places){const b=$('place-'+p.id);b.setAttribute('aria-label',p.name+(p.id===s.place?' (ubicación actual)':' · Consultar'));if(p.id===s.place)b.setAttribute('aria-current','location');else b.removeAttribute('aria-current')}
 renderSelectedPlace();updateCamera();
 renderNeeds('world-needs');upcoming();
 let loc=world.places.find(p=>p.id===s.place);$('world-location').textContent='En '+loc.name;$('location').replaceChildren(el('p',loc.description));if(loc.rooms){let r=el('div','','rooms');for(const name of loc.rooms)r.append(el('span',name));$('location').append(r)}if(loc.id==='home'&&world.building){$('location').append(el('p',world.building.floors+' plantas · '+world.building.units.length+' viviendas · '+world.building.shops.length+' locales'))}
 $('actions').replaceChildren();for(const [id,a] of Object.entries(activities))if(id!=='travel'&&(!a.place||a.place===s.place)){const realMeal=id==='eat'&&s.domestic!==null;const b=btn(a.label+(realMeal?' · ración preparada':a.costCents?' · '+formatEuros(a.costCents)+' €':''),()=>run({type:'activity',id}),!!s.event||(realMeal?!hasPreparedMeal(s.domestic,s.hour):!canAfford(s.moneyCents,a.costCents??'0')));b.id='action-'+id;$('actions').append(b)}

 }else if(activeView==='routine'){
 const today=dayIndex(s.hour), slots=s.week[today], blocks=[];
 for(let i=0;i<24;i++){const last=blocks.at(-1);if(last?.id===slots[i])last.end=i+1;else blocks.push({id:slots[i],start:i,end:i+1})}
 const hour=h=>String(h).padStart(2,'0')+':00';
 $('routine-summary').textContent='Hoy · '+dayNames[today]+' · Próxima actividad: '+activities[plannedAt(s)].label;
 $('agenda').replaceChildren(...blocks.map(b=>el('li',hour(b.start)+'–'+hour(b.end)+' · '+activities[b.id].label,b.start<=s.hour%24&&s.hour%24<b.end?'current-slot':'')));
 $('days').replaceChildren();dayNames.forEach((name,i)=>{let b=btn(name,()=>{pause();editDay=i;render()});b.id='routine-day-'+i;b.setAttribute('aria-pressed',String(i===editDay));if(i===editDay)b.className='selected';$('days').append(b)});
 $('routine').replaceChildren();s.week[editDay].forEach((a,i)=>{let r=el('label',String(i).padStart(2,'0')+':00','row'),sel=document.createElement('select');if(editDay===dayIndex(s.hour)&&i===s.hour%24)r.classList.add('current-slot');for(const [id,v] of Object.entries(activities)){let o=el('option',v.label);o.value=id;sel.append(o)}sel.id='routine-slot-'+i;sel.value=a;sel.disabled=!!s.routineSchedule;sel.onfocus=pause;sel.onchange=()=>run({type:'routine.set',day:editDay,hour:i,id:sel.value});r.append(sel);$('routine').append(r)});
 }else if(activeView==='contacts')renderContacts();
 else if(activeView==='economy')$('economy-info').replaceChildren(el('p','Saldo disponible: '+formatEuros(s.moneyCents)+' €'),el('p','Ingreso por hora de trabajo: '+formatEuros(activities.work.incomeCents)+' €'),el('p',(s.domestic!==null?'Comida de la despensa (laboratorio)':'Comida: '+formatEuros(activities.eat.costCents)+' €')+' · Gastos diarios de vivienda y servicios: '+formatEuros(economyRules.dailyHousing)+' €'),el('p','Inventario y presupuesto detallado: pendientes.'));
 else if(activeView==='journal')$('log').replaceChildren(...s.log.map(t=>el('div',t,'log')));
 const target=focused&&$(focused);if(target&&target!==document.activeElement&&!target.disabled&&$('view-'+activeView).contains(target))target.focus({preventScroll:true});
}
$('hour').onclick=()=>run({type:'advance',hours:1});$('day').onclick=()=>run({type:'advance',hours:24});$('week').onclick=()=>run({type:'advance',hours:168});
$('auto').onclick=()=>{if(timer)pause();else{timer=setInterval(()=>run({type:'advance',hours:1},false),Math.max(16,600/speed));$('auto').textContent='Ⅱ Pausa';$('auto').setAttribute('aria-pressed','true')}};
$('copydays').onclick=()=>{pause();if(confirm('¿Copiar este día a los cinco días laborables?')){run({type:'routine.copyWorkdays',day:editDay})}};
$('defaultdays').onclick=()=>{pause();if(confirm('¿Restaurar las rutinas semanales predeterminadas?')){run({type:'routine.restore'})}};
$('reset').onclick=()=>{pause();if(confirm('¿Reiniciar partida?')){editDay=dayIndex(0);activeContact=null;camera=initialCamera();s=initial();routineRevision++;routineNotice='';selectedPlace=s.place;traces.clear();commandWarning='';save();render()}};$('auto').setAttribute('aria-pressed','false');render();

// Both the hourly page and its debug console execute routine.applyWeek.
 // Their template values and saves live in separate namespaces.
let templateStorage=null;try{templateStorage=localStorage;}catch{}
const templatePrefix=debugMode?hourlyDebugTemplatePrefix:hourlyTemplatePrefix;
const templateLibrary=createMinuteTemplateLibrary({storage:templateStorage,catalog:activities,prefix:templatePrefix});
function routineDate(minute){
 return 'lunes '+new Date(Date.UTC(2030,0,1)+minute*60000).toISOString().split('T')[0]+' a las 00:00 (hora del juego)';
}
function renderRoutineSchedule(){
 const note=$('routine-schedule-note'),cancel=$('routine-schedule-cancel');
 const q=s.routineSchedule;
 const text=q?'«'+q.name+'» · '+routineDate(q.at)+'. '+(hourToMinute(s.hour)>=q.at?'Pendiente: resuelve la decisión actual.':'La rutina actual sigue activa.')
  :routineNotice||'No hay una rutina programada.';
 if(note.textContent!==text)note.textContent=text;
 cancel.hidden=!q;cancel.disabled=!q;
 $('copydays').disabled=!!q;$('defaultdays').disabled=!!q;
}
function routineError(code){
 const messages={EVENT_PENDING:'Resuelve la decisión pendiente antes de aplicar la plantilla.',
  INVALID_WEEK:'La plantilla contiene una semana no válida.',
  INVALID_ROUTINE_SCHEDULE:'La programación de rutina no es válida.',
  ROUTINE_SCHEDULE_EXISTS:'Ya hay una rutina programada. Cancélala antes de cambiar la rutina activa.',
  NO_ROUTINE_SCHEDULE:'Ya no hay una rutina programada.',
  CLOCK_HORIZON:'El próximo lunes queda fuera del reloj de la partida.',
  ROUTINE_PREVIEW_STALE:'La partida cambió desde la confirmación. Abre otra vez la plantilla.',
  STALE_STORAGE:'El guardado cambió o no pudo leerse. Recarga antes de aplicar.',
  ROUTINE_STORAGE_FAILED:'No se pudo guardar la partida. La rutina activa no ha cambiado; puedes reintentar o cancelar.'};
 return {ok:false,retry:code==='ROUTINE_STORAGE_FAILED',message:messages[code]??('Cambio de rutina rechazado: '+code)};
}
function previewRoutine(week,name){
 pause();const scheduled=name!==undefined;
 const command={type:scheduled?'routine.scheduleWeek':'routine.applyWeek',...(scheduled?{name}:{}),week:week.map(day=>[...day]),expectedWeek:structuredClone(s.week),expectedHour:s.hour};
 const result=executeCommand(s,command);if(!result.ok)return routineError(result.code);
 let changed=0,obligations=0;const duties=new Set(['work','study','sleep']);
 for(let d=0;d<7;d++)for(let h=0;h<24;h++){
  const a=s.week[d][h],b=week[d][h];if(a!==b){changed++;if(duties.has(a)||duties.has(b))obligations++;}
 }
 return {ok:true,command:{...command,revision:routineRevision},changed,obligations,...(scheduled?{date:routineDate(result.state.routineSchedule.at)}:{})};
}
function applyRoutine(command){
 pause();
 if(command.revision!==routineRevision)return routineError('ROUTINE_PREVIEW_STALE');
 const result=executeCommand(s,command);if(!result.ok)return routineError(result.code);
 try{commitRoutineState(result.state);}catch(e){return routineError(e.code??'ROUTINE_STORAGE_FAILED');}
 if(command.type==='routine.cancelScheduledWeek')routineNotice='Programación cancelada. La rutina activa no ha cambiado.';
 traces.append(result.trace);render();return {ok:true};
}
$('routine-schedule-cancel').onclick=()=>{
 pause();const q=s.routineSchedule;if(!q)return;
 const command={type:'routine.cancelScheduledWeek',expectedAt:q.at,expectedCreatedAt:q.createdAt,expectedName:q.name,
  expectedWeek:structuredClone(q.week),revision:routineRevision};
 if(!confirm('¿Cancelar la programación de «'+q.name+'»? La rutina activa no cambiará.'))return;
 const result=applyRoutine(command),status=$('m-template-status');
 status.textContent=result.ok?'Programación cancelada y partida guardada.':result.message;
 if(result.ok)$('routine-schedule-note').focus();else status.focus();
};
function getRoutineTemplate(id){
 const item=templateLibrary.list().entries.find(entry=>entry.id===id);if(!item)throw Error('ROUTINE_TEMPLATE_NOT_FOUND');
 return {name:item.name,week:templateLibrary.weekForApplication(item)};
}
mountMinuteTemplateLibrary({doc:document,storage:templateStorage,templatePrefix,catalog:activities,
 getWeek:()=>s.week,canCapture:()=>true,activityLabel:id=>activities[id].label,
 previewApplication:previewRoutine,commitApplication:applyRoutine,previewSchedule:previewRoutine,commitSchedule:applyRoutine});

if(debugMode){const {mountDebug}=await import('./debug/ui.mjs');refreshDebug=mountDebug({getState:()=>s,commit:next=>{pause();s=next;routineRevision++;routineNotice='';save();render()},commitRoutine:next=>{pause();commitRoutineState(next);render()},listRoutines:()=>templateLibrary.list().entries.map(({id,name})=>({id,name})),getRoutineWeek:id=>getRoutineTemplate(id).week,getRoutineTemplate,getTrace:()=>traces.read(),appendTrace:records=>traces.append(records),pause,setSpeed:n=>{speed=n},loadNormal:()=>{const raw=localStorage.getItem('routinebound-v1');if(!raw)throw Error('No hay partida normal guardada');const next=load(raw);s=next;routineRevision++;routineNotice='';traces.clear();save();render()}});document.body.classList.add('debug-mode');}

// Separate opt-in UI: never read the ordinary granular save or actor store.
import {createHybridPilotSession,hybridPilotSizes,hybridPilotStops} from '../application/hybrid-pilot-session.mjs';
import {minuteActivities,minuteDurations} from '../application/minute-engine.mjs';
import {districtPlaces} from '../domain/district.mjs';
import {clockParts} from '../domain/clock.mjs';
import {readMinuteNeeds} from '../domain/minute-needs.mjs';
import {formatEuros,economyRules} from '../domain/economy.mjs';
import {hybridPilotTemplatePrefix} from '../application/routine-templates.mjs';
import {mountMinuteTemplateLibrary} from './minute-template-library.mjs';
export function mountHybridPilot({doc=globalThis.document,win=globalThis}={}){
 const $=id=>doc.getElementById('p-'+id),el=(tag,text)=>{const n=doc.createElement(tag);n.textContent=text;return n;};
 let storage=null;try{storage=win.localStorage;}catch{}
 const session=createHybridPilotSession({storage});
 let timer=null,generation=0,target=null,message='Selecciona una población.',saveTiming='',routineNotice='',saveInFlight=false;
 const buttons=['plus1','plus5','plus15','hour','day','action-start','cancel','water','secondary-cancel','travel','initiative','talk','event-accept','event-reject','invitation-accept','invitation-reject'];
 function choices(node,items,selected){
  node.replaceChildren(...items.map(([id,label])=>{const o=el('option',label);o.value=String(id);return o;}));
  if(items.some(([id])=>String(id)===String(selected)))node.value=String(selected);
 }
 choices($('size'),hybridPilotSizes.map(n=>[n,String(n)]),session.view().npcs??100);
 choices($('action'),Object.keys(minuteDurations).filter(id=>id!=='travel').map(id=>[id,minuteActivities[id].label]),'rest');
 choices($('destination'),districtPlaces.map(p=>[p.id,p.name]),'work');
 function stop(text){generation++;if(timer!==null)win.clearTimeout(timer);timer=null;target=null;if(text)message=text;}
 function render(){
  const t=performance.now(),v=session.view(),o=v.observation,running=target!==null;
  $('world').hidden=!v.ready;$('save').disabled=!v.ready||running||saveInFlight;$('start').disabled=running;$('size').disabled=running;
  $('status').textContent=message;
  $('storage').textContent=[v.storageWarning,v.ready?(v.dirty?'Cambios sin guardar.':'Guardado experimental al día.'):''].filter(Boolean).join(' ');
  for(const id of buttons)$(id).disabled=!v.ready||running||!!v.detailWarning;
  $('pause').disabled=!running;
  if(!o)return;
  const p=o.player,c=clockParts(o.minute),activity=p.timeline.activity;
  $('clock').dataset.minute=String(o.minute);$('clock').textContent='Día '+(c.day+1)+' · '+String(c.hour).padStart(2,'0')+':'+String(c.minute).padStart(2,'0');
  $('place').textContent='Ubicación: '+(districtPlaces.find(x=>x.id===p.place)?.name??'En desplazamiento');
  $('money').textContent='Saldo: '+formatEuros(p.moneyCents)+' €';
  $('activity').textContent=activity?'Actividad: '+(minuteActivities[activity.id]?.label??activity.id)+' · '+(activity.end-o.minute)+' min restantes':'Sin actividad en curso';
  const n=readMinuteNeeds(p.needs);$('needs').textContent='Energía '+n.energy.toFixed(1)+' · Saciedad '+n.satiety.toFixed(1)+' · Hidratación '+n.hydration.toFixed(1)+' · Salud '+n.health.toFixed(1);
  const event=p.event,offer=p.initiative?.pending;
  $('event').hidden=!event;$('invitation').hidden=!offer;
  $('event-text').textContent=event?(event==='project'?'Sara propone un proyecto.':'Sesión especial de judo.')+' ¿Invertir '+formatEuros(economyRules.opportunityCost)+' €?':'';
  $('invitation-text').textContent=offer?(o.contacts.find(x=>x.id===offer.npcId)?.name??'Una persona cercana')+' propone conversar '+offer.duration+' min.':'';
  if(event||offer)for(const id of buttons)$(id).disabled=true;
  if(event&&!running&&!v.detailWarning)$('event-accept').disabled=$('event-reject').disabled=false;
  if(offer&&!running&&!v.detailWarning)$('invitation-accept').disabled=$('invitation-reject').disabled=false;
  const local=o.contacts.filter(x=>x.context==='place'),selected=$('npc').value;
  $('contacts').replaceChildren(...(o.contacts.length?o.contacts.map(x=>el('p',x.name+(x.context==='place'?' · mismo lugar':' · en la calle'))):[el('p','No ves a nadie cerca.')]));
  choices($('npc'),local.map(x=>[x.id,x.name]),selected);
  if(!local.length)$('talk').disabled=true;
  $('initiative').textContent=p.initiative?.enabled?'Desactivar propuestas':'Activar propuestas';
  const queued=p.routineSchedule;
  const note=$('routine-schedule-note'),cancelSchedule=$('routine-schedule-cancel');
  if(note&&cancelSchedule){
   const text=queued?'«'+queued.name+'» · '+routineDate(queued.at)+'. '+(o.minute>=queued.at?'Pendiente hasta que termine el bloqueo actual.':'La rutina actual sigue activa.')
    :routineNotice||'No hay una rutina programada.';
   const visible=text+(v.dirty?' Cambios de la prueba sin guardar.':'');
   if(note.textContent!==visible)note.textContent=visible;
   cancelSchedule.hidden=!queued;cancelSchedule.disabled=!queued||running||!!v.detailWarning;
  }
  $('history').textContent='Conversación activa: '+(o.encounters.active?'sí':'no')+' · Minutos de conversación registrados: '+Object.values(o.encounters.history).reduce((a,h)=>a+h.minutes,0);
  $('detail').textContent=v.npcs+' NPC · '+v.detail.detailed+' detallados · '+v.detail.compact+' compactos · '+v.detail.blocked+' conversiones bloqueadas';
  $('timing').textContent=v.timings?'Último bloque: motor '+v.timings.commandMs.toFixed(1)+' ms · detalle '+v.timings.detailMs.toFixed(1)+' ms · total '+v.timings.totalMs.toFixed(1)+' ms':'Sin mediciones de avance.';
  if(v.timings)$('timing').dataset.totalMs=String(v.timings.totalMs);else delete $('timing').dataset.totalMs;
  $('save-timing').textContent=saveTiming;$('render').textContent='Actualización DOM: '+(performance.now()-t).toFixed(1)+' ms';
 }
 function failure(e){stop('Prueba detenida: '+(e.code??'PILOT_EXECUTION_ERROR')+'. No se reintenta automáticamente.');render();}
 function manual(command){
  if(target!==null)return;
  try{const queued=session.view().observation.player.routineSchedule;const r=session.execute(command);noteApplied(queued,r);message=r.detailWarning??(r.ok?'Acción confirmada.':'Acción rechazada: '+r.code);render();}catch(e){failure(e);}
 }
 function tick(token){
  if(token!==generation||target===null)return;
  timer=null;
  try{
   const from=session.view().observation.minute,step=Math.min(15-from%15,target-from);
   const queued=session.view().observation.player.routineSchedule;
   const r=session.execute({type:'routine.advance',minutes:step});noteApplied(queued,r);
   if(hybridPilotStops(r))stop(r.detailWarning??('Prueba detenida: '+r.code));
   else if(r.observation.minute>=target)stop('Salto completado.');
   else message='Avanzando por bloques confirmados…';
   render();
   if(target!==null)timer=win.setTimeout(()=>tick(token),0);
  }catch(e){failure(e);}
 }
 function advance(minutes,keyboard=false){
  const v=session.view();if(target!==null||!v.ready||v.detailWarning||v.observation.player.event||v.observation.player.initiative?.pending)return;
  target=v.observation.minute+minutes;const token=++generation;message='Avanzando…';render();
  if(keyboard)$('status').focus();
  timer=win.setTimeout(()=>tick(token),0);
 }
 for(const id of ['plus1','plus5','plus15','hour','day'])$(id).onclick=e=>advance(Number($(id).dataset.advance),e?.detail===0&&doc.activeElement===$(id));
 $('pause').onclick=()=>{stop('Pausa. Los bloques confirmados se conservan.');render();};
 $('start').onclick=()=>{
  const v=session.view(),replace=v.ready||v.replaceRequired;
  if(replace&&!win.confirm('¿Iniciar otra prueba? El guardado experimental anterior se conservará hasta que guardes la nueva.'))return;
  try{session.start(Number($('size').value),{replace});saveTiming='';routineNotice='';message='Prueba iniciada.';render();}catch(e){failure(e);}
 };
 $('save').onclick=async()=>{
  if(saveInFlight||target!==null||!session.view().ready)return;
  saveInFlight=true;saveTiming='Guardado pendiente…';render();
  try{
   let locks=null;try{locks=win.navigator?.locks??null;}catch{}
   const r=await session.saveExclusive(locks);
   saveTiming='Guardado '+(r.ok?'confirmado':'fallido')+' · '+r.ms.toFixed(1)+' ms';
  }catch{saveTiming='Guardado fallido. El estado confirmado sigue en memoria.';}
  finally{saveInFlight=false;render();}
 };
 $('action-start').onclick=()=>manual({type:'activity.start',id:$('action').value});
 $('cancel').onclick=()=>manual({type:'activity.cancel'});
 $('water').onclick=()=>manual({type:'secondary.start',id:'water'});
 $('secondary-cancel').onclick=()=>manual({type:'secondary.cancel'});
 $('travel').onclick=()=>manual({type:'activity.start',id:'travel',destination:$('destination').value,mode:'walk'});
 $('initiative').onclick=()=>manual({type:'initiative.configure',enabled:!session.view().observation.player.initiative?.enabled,duringActivities:true});
 $('talk').onclick=()=>manual({type:'encounter.start',npcId:$('npc').value,duration:Number($('duration').value),...($('mode').value==='secondary'?{mode:'secondary'}:{})});
 for(const [id,type,accept] of [['event-accept','event.resolve',true],['event-reject','event.resolve',false],['invitation-accept','initiative.respond',true],['invitation-reject','initiative.respond',false]])$(id).onclick=e=>{
  const panel=$(type==='event.resolve'?'event':'invitation');
  const keyboard=e?.detail===0&&doc.activeElement===$(id)&&!panel.hidden;
  manual({type,accept});
  if(keyboard&&panel.hidden)$('status').focus();
 };
 // Routine controls reuse the granular library renderer, but the
 // experimental namespace and checkpoint contract are independent.
 function routineDate(minute){
  return 'lunes '+new Date(Date.UTC(2030,0,1)+minute*60000).toISOString().split('T')[0]+' a las 00:00 (hora del juego)';
 }
 function routineAvailability(){
  const v=session.view();
  if(!v.ready||v.detailWarning)return {ok:false,message:'La prueba no está disponible.'};
  if(target!==null)return {ok:false,retry:true,message:'Pausa el avance antes de cambiar la rutina.'};
  return null;
 }
 function routineError(code){
  const messages={ROUTINE_PREVIEW_STALE:'La prueba cambió desde la confirmación. Abre otra vez la plantilla.',
   ROUTINE_SCHEDULE_EXISTS:'Ya hay una rutina programada. Cancélala antes de cambiar la rutina activa.',
   NO_ROUTINE_SCHEDULE:'Ya no hay una rutina programada.',
   ACTIVITY_BUSY:'Termina la actividad o el viaje actual antes de aplicar la plantilla.',
   SLOT_ALREADY_SERVED:'El bloque actual ya se ha completado. Espera al siguiente bloque.',
   EVENT_PENDING:'Resuelve la decisión pendiente antes de cambiar la rutina.',
   INVITATION_PENDING:'Responde a la invitación antes de cambiar la rutina.',
   CLOCK_HORIZON:'El próximo lunes queda fuera del reloj de la prueba.'};
  return {ok:false,message:messages[code]??('Cambio de rutina rechazado: '+code)};
 }
 function previewRoutine(week,name){
  const blocked=routineAvailability();if(blocked)return blocked;
  const player=session.view().observation.player,scheduled=name!==undefined;
  const command={type:scheduled?'routine.scheduleWeek':'routine.applyWeek',week:week.map(day=>[...day]),
   ...(scheduled?{name}:{}),expectedMinute:player.timeline.minute,expectedServedSlot:player.servedSlot,
   expectedWeek:player.week.map(day=>[...day])};
  try{
   const preview=session.previewRoutine(command);if(!preview.ok)return routineError(preview.code);
   let changed=0,obligations=0;
   const duties=new Set(['work','study','sleep']);
   for(let d=0;d<7;d++)for(let h=0;h<24;h++){
    const a=player.week[d][h],b=week[d][h];
    if(a!==b){changed++;if(duties.has(a)||duties.has(b))obligations++;}
   }
   return {ok:true,changed,obligations,command:preview,...(scheduled?{date:routineDate(preview.at)}:{})};
  }catch(e){return routineError(e.code??'PILOT_ROUTINE_PREVIEW_FAILED');}
 }
 function noteApplied(queued,result){
  if(result.ok&&queued&&!result.observation.player.routineSchedule)
   routineNotice='Se aplicó «'+queued.name+'» a la rutina activa.';
 }
 function commitRoutine(preview){
  const blocked=routineAvailability();if(blocked)return blocked;
  try{
   const result=session.confirmRoutine(preview);
   if(!result.ok){render();return routineError(result.code);}
   const type=preview.command.type;
   routineNotice=type==='routine.cancelScheduledWeek'?'Programación cancelada. La rutina activa no ha cambiado.'
    :type==='routine.applyWeek'?'Rutina aplicada a la prueba.':'';
   const label=type==='routine.cancelScheduledWeek'?'Programación cancelada.':type==='routine.scheduleWeek'?'Rutina programada en la prueba.':'Rutina aplicada a la prueba.';
   message=label+' Pulsa Guardar prueba para conservar el cambio.'+(result.detailWarning?' '+result.detailWarning:'');
   render();return {ok:true,message};
  }catch(e){failure(e);return routineError(e.code??'PILOT_ROUTINE_EXECUTION_FAILED');}
 }
 const cancelSchedule=$('routine-schedule-cancel');
 if(cancelSchedule)cancelSchedule.onclick=()=>{
  const status=doc.getElementById('m-template-status'),blocked=routineAvailability();
  if(blocked){status.textContent=blocked.message;status.focus();return;}
  const q=session.view().observation.player.routineSchedule;if(!q)return;
  try{
   const preview=session.previewRoutine({type:'routine.cancelScheduledWeek',expectedAt:q.at,expectedCreatedAt:q.createdAt,
    expectedName:q.name,expectedWeek:q.week.map(day=>[...day])});
   if(!preview.ok){status.textContent=routineError(preview.code).message;status.focus();return;}
   if(!win.confirm('¿Cancelar la programación de «'+q.name+'»? La rutina activa no cambiará.'))return;
   const result=commitRoutine(preview);status.textContent=result.message;
   if(result.ok)$('routine-schedule-note').focus();else status.focus();
  }catch(e){status.textContent=routineError(e.code??'PILOT_ROUTINE_PREVIEW_FAILED').message;status.focus();}
 };
 // Templates are shared independently of the explicit world checkpoint.
 // A short namespace lease serializes selection checks and mutations, including new copies.
 const withTemplateMutation=operation=>{
  let locks;try{locks=win.navigator?.locks;}catch{}
  if(typeof locks?.request!=='function')throw Error('TEMPLATE_LOCK_UNAVAILABLE');
  return locks.request(hybridPilotTemplatePrefix+'writer',operation);
 };
 mountMinuteTemplateLibrary({doc,storage,templatePrefix:hybridPilotTemplatePrefix,catalog:minuteDurations,withTemplateMutation,
  activityLabel:id=>minuteActivities[id].label,getWeek:()=>session.view().observation.player.week,
  canCapture:()=>!routineAvailability(),previewApplication:previewRoutine,previewSchedule:previewRoutine,
  commitApplication:commitRoutine,commitSchedule:commitRoutine});
 // Do not write a large world in an unload callback. Browser/mobile
 // unload delivery is unreliable; explicit checkpoints are the contract.
 win.addEventListener('beforeunload',event=>{if(session.view().dirty){event.preventDefault();event.returnValue='';}});
 if(session.view().ready)message='Prueba recuperada.';
 render();
}

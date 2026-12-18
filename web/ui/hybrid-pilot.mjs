// Separate opt-in UI: never read the ordinary granular save or actor store.
import {createHybridPilotSession,hybridPilotSizes,hybridPilotStops} from '../application/hybrid-pilot-session.mjs';
import {minuteActivities,minuteDurations} from '../application/minute-engine.mjs';
import {districtPlaces} from '../domain/district.mjs';
import {clockParts} from '../domain/clock.mjs';
import {readMinuteNeeds} from '../domain/minute-needs.mjs';
import {formatEuros,economyRules} from '../domain/economy.mjs';
import {monthlyPayrollLines} from './monthly-payroll-view.mjs';
export function mountHybridPilot({doc=globalThis.document,win=globalThis}={}){
 const $=id=>doc.getElementById('p-'+id),el=(tag,text)=>{const n=doc.createElement(tag);n.textContent=text;return n;};
 let storage=null;try{storage=win.localStorage;}catch{}
 const session=createHybridPilotSession({storage});
 let timer=null,generation=0,target=null,message='Selecciona una población.',saveTiming='';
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
  $('world').hidden=!v.ready;$('save').disabled=!v.ready||running;$('start').disabled=running;$('size').disabled=running;
  $('status').textContent=message;
  $('storage').textContent=[v.storageWarning,v.ready?(v.dirty?'Cambios sin guardar.':'Guardado experimental al día.'):''].filter(Boolean).join(' ');
  for(const id of buttons)$(id).disabled=!v.ready||running||!!v.detailWarning;
  $('pause').disabled=!running;
  if(!o)return;
  const p=o.player,c=clockParts(o.minute),activity=p.timeline.activity;
  $('clock').dataset.minute=String(o.minute);$('clock').textContent='Día '+(c.day+1)+' · '+String(c.hour).padStart(2,'0')+':'+String(c.minute).padStart(2,'0');
  $('place').textContent='Ubicación: '+(districtPlaces.find(x=>x.id===p.place)?.name??'En desplazamiento');
  $('money').textContent=['Saldo disponible: '+formatEuros(p.moneyCents)+' €',...monthlyPayrollLines(p)].join(' · ');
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
  $('history').textContent='Conversación activa: '+(o.encounters.active?'sí':'no')+' · Minutos de conversación registrados: '+Object.values(o.encounters.history).reduce((a,h)=>a+h.minutes,0);
  $('detail').textContent=v.npcs+' NPC · '+v.detail.detailed+' detallados · '+v.detail.compact+' compactos · '+v.detail.blocked+' conversiones bloqueadas';
  $('timing').textContent=v.timings?'Último bloque: motor '+v.timings.commandMs.toFixed(1)+' ms · detalle '+v.timings.detailMs.toFixed(1)+' ms · total '+v.timings.totalMs.toFixed(1)+' ms':'Sin mediciones de avance.';
  if(v.timings)$('timing').dataset.totalMs=String(v.timings.totalMs);else delete $('timing').dataset.totalMs;
  $('save-timing').textContent=saveTiming;$('render').textContent='Actualización DOM: '+(performance.now()-t).toFixed(1)+' ms';
 }
 function failure(e){stop('Prueba detenida: '+(e.code??'PILOT_EXECUTION_ERROR')+'. No se reintenta automáticamente.');render();}
 function manual(command){
  if(target!==null)return;
  try{const r=session.execute(command);message=r.detailWarning??(r.ok?'Acción confirmada.':'Acción rechazada: '+r.code);render();}catch(e){failure(e);}
 }
 function tick(token){
  if(token!==generation||target===null)return;
  timer=null;
  try{
   const from=session.view().observation.minute,step=Math.min(15-from%15,target-from);
   const r=session.execute({type:'routine.advance',minutes:step});
   if(hybridPilotStops(r))stop(r.detailWarning??('Prueba detenida: '+r.code));
   else if(r.observation.minute>=target)stop('Salto completado.');
   else message='Avanzando por bloques confirmados…';
   render();
   if(target!==null)timer=win.setTimeout(()=>tick(token),0);
  }catch(e){failure(e);}
 }
 function advance(minutes){
  const v=session.view();if(target!==null||!v.ready||v.detailWarning||v.observation.player.event||v.observation.player.initiative?.pending)return;
  target=v.observation.minute+minutes;const token=++generation;message='Avanzando…';render();timer=win.setTimeout(()=>tick(token),0);
 }
 for(const id of ['plus1','plus5','plus15','hour','day'])$(id).onclick=()=>advance(Number($(id).dataset.advance));
 $('pause').onclick=()=>{stop('Pausa. Los bloques confirmados se conservan.');render();};
 $('start').onclick=()=>{
  const v=session.view(),replace=v.ready||v.replaceRequired;
  if(replace&&!win.confirm('¿Iniciar otra prueba? El guardado experimental anterior se conservará hasta que guardes la nueva.'))return;
  try{session.start(Number($('size').value),{replace});saveTiming='';message='Prueba iniciada.';render();}catch(e){failure(e);}
 };
 $('save').onclick=()=>{const r=session.save();saveTiming='Guardado '+(r.ok?'confirmado':'fallido')+' · '+r.ms.toFixed(1)+' ms';render();};
 $('action-start').onclick=()=>manual({type:'activity.start',id:$('action').value});
 $('cancel').onclick=()=>manual({type:'activity.cancel'});
 $('water').onclick=()=>manual({type:'secondary.start',id:'water'});
 $('secondary-cancel').onclick=()=>manual({type:'secondary.cancel'});
 $('travel').onclick=()=>manual({type:'activity.start',id:'travel',destination:$('destination').value,mode:'walk'});
 $('initiative').onclick=()=>manual({type:'initiative.configure',enabled:!session.view().observation.player.initiative?.enabled,duringActivities:true});
 $('talk').onclick=()=>manual({type:'encounter.start',npcId:$('npc').value,duration:Number($('duration').value),...($('mode').value==='secondary'?{mode:'secondary'}:{})});
 for(const [id,type,accept] of [['event-accept','event.resolve',true],['event-reject','event.resolve',false],['invitation-accept','initiative.respond',true],['invitation-reject','initiative.respond',false]])$(id).onclick=()=>manual({type,accept});
 // Do not write a large world in an unload callback. Browser/mobile
 // unload delivery is unreliable; explicit checkpoints are the contract.
 win.addEventListener('beforeunload',event=>{if(session.view().dirty){event.preventDefault();event.returnValue='';}});
 if(session.view().ready)message='Prueba recuperada.';
 render();
}

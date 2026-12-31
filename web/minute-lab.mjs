// Browser adapter for the minute laboratory. All gameplay mutations use
// executeMinuteCommand; timers schedule commands but never own game time.
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteDurations,minuteActivities as activities} from './application/minute-engine.mjs';
import {monthlyPayrollLines} from './ui/monthly-payroll-view.mjs';
import {foodQuantity,foodDuration,planMinuteFood,quoteMinuteFoodCompletion,preparedPortions,preparedPortionsAt} from './domain/minute-food.mjs';
import {bankStock,foodAidCooldownRemaining,foodAidEligibility,foodAidServiceOpen} from './domain/food-bank.mjs';
import {quotePhysicalTravel,walkingProgress,bicycleRules,bicycleAvailable,currentBicyclePosition,carAvailable,currentCarPosition,canCancelTravel} from './domain/walking.mjs';
import {busRules} from './domain/bus-service.mjs';
import {busPolicyAt} from './domain/bus-budget.mjs';
import {carRules,quoteCarRefuel,microlitresPerLitre,carFuelRequired} from './domain/car.mjs';
import {transportPreference} from './domain/transport-policy.mjs';
import {fuelPolicyAt,essentialReserveCents,autoFuelRules} from './domain/fuel-budget.mjs';
import {forecastFuelDemand} from './domain/minute-fuel-plan.mjs';
import {isFoodBlock,planFoodProvision} from './domain/minute-food-plan.mjs';
import {mountMinuteShell} from './ui/minute-shell.mjs';
import {createPausedJumpStorage} from './ui/paused-jump-storage.mjs';
import {perceivedNpcName} from './domain/npc-identities.mjs';
import {activePopulationIds,neighborhoodEnabled,generatedNeighborhoodEnabled,districtPopulationEnabled,cityPopulationEnabled,urbanPopulationEnabled,studentEmploymentEnabled} from './application/minute-population.mjs';
import {secondaryAvailable} from './domain/secondary-actions.mjs';
import {conversationDurations,encounterAvailability,secondaryEncounterAvailability} from './application/minute-encounters.mjs';
import {districtPlaces,activityAllowedAtPlace,requiredActivityPlace} from './domain/district.mjs';
import {clockParts,MAX_MINUTE,MINUTES_PER_DAY,addMinutes} from './domain/clock.mjs';
import {dayNames} from './domain/routines.mjs';
import {activityProgress} from './domain/timeline.mjs';
import {minutePlannedAt} from './domain/minute-routines.mjs';
import {readMinuteNeeds} from './domain/minute-needs.mjs';
import {canAfford,economyRules,formatEuros,parseEuros} from './domain/economy.mjs';
import {mountMinuteTemplateLibrary} from './ui/minute-template-library.mjs';

export const minuteSaveKey='routinebound-minute-lab-v2';
export const fastChunkMinutes=120;
const speeds=[1,5,15,60];
const needLabels={energy:'Energía',satiety:'Saciedad',hydration:'Hidratación',hygiene:'Higiene',health:'Salud',stress:'Estrés'};
const urgencyLabels={energy:'Energía baja',satiety:'Saciedad baja',hydration:'Hidratación baja',hygiene:'Higiene baja',health:'Salud baja',stress:'Estrés alto'};
const isCriticalNeed=(key,value)=>Object.hasOwn(needLabels,key)&&(key==='stress'?value>75:value<25);

const skillLabels={coding:'Programación',judo:'Judo',social:'Social'};
const placeName=id=>districtPlaces.find(p=>p.id===id)?.name??'Vía pública';
const hhmm=(h,m=0)=>String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
const duration=n=>n<60?n+' min':Math.floor(n/60)+' h '+(n%60)+' min';
const fuelText=amount=>(amount/microlitresPerLitre).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:3})+' L';
const travelLabel=mode=>mode==='car'?'en coche':mode==='bike'?'en bicicleta':mode==='bus'?'en autobús y a pie':'a pie';
const minuteLabel=minute=>{const p=clockParts(minute);return hhmm(p.hour,p.minute);};
const labels={AID_BANK_REQUIRED:'Activa primero el banco de alimentos.',AID_ALREADY_ENABLED:'El banco ya está activo.',AID_INVENTORY_AND_MOBILITY_REQUIRED:'Activa el inventario doméstico y la movilidad.',AID_WRONG_LOCATION:'Debes estar físicamente en el banco de alimentos.',AID_CLOSED:'No hay tiempo para terminar la recogida dentro del horario.',AID_COOLDOWN:'Todavía no ha terminado la espera entre recogidas.',AID_FOOD_AVAILABLE:'Aún tienes provisiones suficientes.',AID_CAN_AFFORD_FOOD:'Puedes adquirir las provisiones mínimas con tu efectivo.',AID_DAILY_CAPACITY:'Se ha alcanzado el límite de atención de hoy.',AID_STOCK:'No hay ingredientes suficientes en el banco.',AID_DECISION_PENDING:'Resuelve la decisión pendiente.',CITY_POPULATION_REQUIRED:'Amplía primero el distrito a 50 NPC.',URBAN_POPULATION_ALREADY_ENABLED:'La ampliación a 100 NPC ya está activa.',STUDENT_EMPLOYMENT_REQUIRED:'Asigna primero empleos parciales a los estudiantes.',CITY_POPULATION_ALREADY_ENABLED:'La ampliación a 50 NPC ya está activa.',DISTRICT_POPULATION_REQUIRED:'Amplía primero el distrito a 25 NPC.',STUDENT_EMPLOYMENT_ALREADY_ENABLED:'Los empleos parciales ya están asignados.',STUDENT_ROUTINE_CUSTOM:'Hay una rutina de estudiante modificada; no se sustituirá automáticamente.',STUDENT_EMPLOYMENT_BUSY:'Un estudiante ya está trabajando; espera a que termine.',DISTRICT_SHIFT_CAPACITY:'No hay capacidad suficiente en los turnos.',GENERATED_NEIGHBORHOOD_REQUIRED:'Amplía primero el barrio a 10 NPC.',DISTRICT_POPULATION_ALREADY_ENABLED:'La ampliación a 25 NPC ya está activa.',NEIGHBORHOOD_REQUIRED:'Amplía primero el barrio con los dos vecinos iniciales.',GENERATED_NEIGHBORHOOD_ALREADY_ENABLED:'La población generada ya está activa.',NEIGHBORHOOD_ALREADY_ENABLED:'El barrio ya está ampliado.',INVALID_NPC_SOCIAL:'Configuración de encuentros entre NPC no válida.',INVALID_HYDRATION_POLICY:'Configuración de hidratación no válida.',SECONDARY_INCOMPATIBLE:'Esta actividad no admite esa acción secundaria.',SECONDARY_BUSY:'Ya hay una acción secundaria en curso.',SECONDARY_NO_TIME:'No queda tiempo suficiente en la actividad principal.',NO_SECONDARY:'No hay ninguna acción secundaria en curso.',INVITATION_PENDING:'Un personaje quiere conversar. Responde para continuar.',NO_INVITATION:'No hay ninguna propuesta pendiente.',RELATIONSHIPS_REQUIRED:'Activa primero las relaciones dinámicas.',INVALID_INITIATIVE:'Configuración de iniciativa no válida.',RELATIONSHIPS_ALREADY_ENABLED:'Las relaciones dinámicas ya están activas.',POPULATION_DISABLED:'Activa la población autónoma para conversar.',NPC_NOT_NEARBY:'No puedes conversar con alguien que no está contigo.',NPC_IN_TRANSIT:'Para conversar, primero debéis coincidir en un lugar.',NPC_BUSY:'Ahora no está disponible para conversar.',NPC_NO_TIME:'No tiene margen suficiente para esa conversación.',ENCOUNTER_BUSY:'Ya hay una conversación en curso.',INVALID_ENCOUNTER_DURATION:'Elige 5, 10 o 15 minutos.',ENCOUNTER_REQUIRED:'Inicia la conversación desde Contactos.',NO_ENCOUNTER:'No hay ninguna conversación en curso.',POPULATION_ALREADY_ENABLED:'La población autónoma ya está activa.',INVALID_BUS_POLICY:'Configuración de autobús no válida.',BUS_BUDGET_LIMIT:'El billete automático supera el presupuesto disponible.',BUS_NO_CONNECTION:'No hay conexión útil en autobús entre esas ubicaciones. Puedes ir a pie.',BUS_NO_SERVICE:'No hay autobús disponible en los próximos 30 minutos. Elige otro medio.',BUS_IN_MOTION:'Espera a la siguiente parada para bajar del autobús.',BUS_REDIRECT:'Para cambiar de destino, cancela en una parada y elige otro viaje.',INVALID_FUEL_POLICY:'Configuración de repostaje no válida.',FUEL_BUDGET_LIMIT:'El repostaje automático supera el presupuesto disponible.',CAR_UNAVAILABLE:'El coche no está en tu ubicación actual.',CAR_ALREADY_OWNED:'Ya tienes un coche.',CAR_PARKING:'No se puede aparcar en ese destino. Elige otro lugar o camina.',CAR_ACCESS:'No hay acceso para coches desde esa posición.',INSUFFICIENT_FUEL:'No hay combustible suficiente para completar el trayecto.',INVALID_FUEL_QUANTITY:'Indica una cantidad entera de litros entre 1 y 40.',FUEL_TANK_CAPACITY:'La cantidad supera la capacidad del depósito.',INVALID_TRANSPORT_PREFERENCE:'La preferencia de transporte no es válida.',BICYCLE_UNAVAILABLE:'La bicicleta no está en tu ubicación actual.',BICYCLE_ALREADY_OWNED:'Ya tienes una bicicleta.',MOBILITY_DISABLED:'Activa la red de movilidad antes de comprar o usar una bicicleta.',NO_ROUTE:'No existe una ruta hasta ese lugar.',INVALID_DESTINATION:'Ya estás en ese lugar o el destino no es válido.',FOOD_STOCK:'No hay existencias suficientes. Cancela la actividad si está bloqueada y vuelve a planificar.',FOOD_CAPACITY:'No hay espacio suficiente para las provisiones.',FOOD_BUDGET_LIMIT:'Presupuesto semanal de alimentación insuficiente.',FOOD_CONFIG:'El presupuesto o el número de raciones no es válido.',EVENT_PENDING:'Decisión pendiente. Resuelve el evento y reanuda el salto.',INSUFFICIENT_FUNDS:'Fondos insuficientes. Puedes cancelar la actividad bloqueada.',WRONG_LOCATION:'Debes estar en el lugar indicado.',ACTIVITY_BUSY:'Ya hay una actividad en curso.',SLOT_ALREADY_SERVED:'Este bloque ya se ha completado.',CLOCK_HORIZON:'Límite del reloj alcanzado.'};

export function mountMinuteLab({doc=globalThis.document,storage=globalThis.localStorage,
 schedule=(fn,ms)=>setTimeout(fn,ms),unschedule=id=>clearTimeout(id),
 jumpStorage=createPausedJumpStorage(),
 confirmReset=()=>globalThis.confirm('¿Reiniciar únicamente la partida granular?'),
 confirmRoutine=message=>globalThis.confirm(message)}={}){
 const $=id=>doc.getElementById('m-'+id);
 const el=(tag,txt='')=>{const n=doc.createElement(tag);n.textContent=txt;return n;};
 const foodConfigNote=el('p');
 foodConfigNote.id='m-food-config-note';foodConfigNote.setAttribute('role','status');foodConfigNote.hidden=true;
 $('food-config').append(foodConfigNote);
 for(const id of ['food-mode','food-target','food-budget','food-save'])$(id).setAttribute('aria-describedby',foodConfigNote.id);
 let state=createMinuteGame({food:true,walking:true}),locked=false,storageWarning='',status='Listo para avanzar.',mode=null,timer=null,generation=0,target=null,report=null;
 let expectedStoredRaw,staleStorage=false,unsaved=false,travelFinishDestination=null,recoverableJump=false,recoveringJump=false,disposed=false;
 let routineScheduleNotice='';
 try{
  const raw=storage.getItem(minuteSaveKey);expectedStoredRaw=raw;
  if(raw!==null){try{state=loadMinuteGame(raw);}catch{locked=true;storageWarning='El guardado granular no es válido. Se conserva hasta que confirmes el reinicio.';}}
 }catch{storageWarning='No se ha podido leer el almacenamiento local.';}
 // Protect against an already superseded save. localStorage does not
 // make the read/check/write sequence atomic across simultaneous writers.
 function storageCurrent(){
  if(staleStorage)return false;
  try{
   if(expectedStoredRaw===undefined)return null;
   if(storage.getItem(minuteSaveKey)===expectedStoredRaw)return true;
  }catch{return null;}
  staleStorage=true;locked=true;target=null;discardJump();
  storageWarning='Otra pestaña cambió el guardado granular. No se ha sobrescrito la partida.'+(unsaved?' Hay cambios de esta pestaña que no están guardados: descarga una copia antes de recargar.':' Recarga para seguir con el guardado actual.');
  return false;
 }
 function save(){
  const current=storageCurrent();if(current===false)return false;
  try{
   if(current!==true)throw Error('Storage unavailable');
   const raw=JSON.stringify(state);storage.setItem(minuteSaveKey,raw);expectedStoredRaw=raw;unsaved=false;storageWarning='';
  }catch{unsaved=true;storageWarning='No se ha podido guardar localmente; el progreso sigue en memoria.';}
  return true;
 }
 function discardJump(){recoverableJump=false;jumpStorage.discard();}
 function rememberJump(){
  if(!recoverableJump||locked||storageWarning||target===null){discardJump();return;}
  void jumpStorage.remember(expectedStoredRaw,target,state.timeline.minute);
 }
 function select(id,options,initial){
  $(id).replaceChildren(...options.map(([value,label])=>{const n=el('option',label);n.value=String(value);return n;}));
  $(id).value=String(initial);
 }
 const entries=Object.entries(minuteDurations).map(([id,n])=>[id,activities[id].label+' · '+duration(n)]);
 select('action',entries.filter(([id])=>id!=='travel'),'water');
 select('talk-mode',[['exclusive','Solo conversar'],['secondary','Conversar durante la actividad']],'exclusive');
 select('talk-duration',conversationDurations.map(n=>[n,n+' min']),'5');
 select('destination',districtPlaces.map(p=>[p.id,p.name]),state.timeline.activity?.id==='travel'?state.timeline.activity.destination:'work');
 select('travel-mode',[['walk','A pie'],['bike','Bicicleta'],['car','Coche'],['bus','Autobús L1']],'walk');
 $('car-litres').value='10';
 select('auto-fuel-mode',[['manual','Solo manual'],['auto','Automático']],fuelPolicyAt(state).enabled?'auto':'manual');
 function syncFuel(){const p=fuelPolicyAt(state);$('auto-fuel-mode').value=p.enabled?'auto':'manual';$('auto-fuel-budget').value=formatEuros(p.budgetCents);}
 syncFuel();
 select('auto-bus-mode',[['manual','Solo manual'],['auto','Permitir autobús automático']],busPolicyAt(state).enabled?'auto':'manual');
 function syncBus(){const p=busPolicyAt(state);$('auto-bus-mode').value=p.enabled?'auto':'manual';$('auto-bus-budget').value=formatEuros(p.budgetCents);}
 syncBus();
 select('auto-transport',[['auto','Automático equilibrado'],['prefer_car','Preferir coche'],['walk','Siempre a pie']],transportPreference(state));
 select('edit-day',dayNames.map((name,i)=>[i,name]),clockParts(state.timeline.minute).dayIndex);
 select('edit-hour',Array.from({length:24},(_,i)=>[i,hhmm(i)]),clockParts(state.timeline.minute).hour);
 select('edit-action',Object.keys(minuteDurations).map(id=>[id,activities[id].label]),'rest');
 $('speed').value='5';
 function syncEdit(){ $('edit-action').value=state.week[Number($('edit-day').value)][Number($('edit-hour').value)]; }
 syncEdit();
 function syncFood(){const d=state.food;$('food-mode').value=d?.mode??'automatic';$('food-target').value=String(d?.target??14);$('food-budget').value=formatEuros(d?.budgetCents??'4400');$('food-rice').value='14';$('food-vegetables').value='14';$('food-cook-quantity').value='14';}
 syncFood();
 function renderRoutineEditor(now=clockParts(state.timeline.minute)){
  const viewingServed=state.servedSlot===now.legacyHour&&Number($('edit-day').value)===now.dayIndex&&Number($('edit-hour').value)===now.hour;
  const scheduled=!!state.routineSchedule;
  const busy=locked||recoveringJump||state.event||state.initiative?.pending||mode!==null||!!state.timeline.activity||scheduled;
  const note=scheduled?'Hay una rutina programada. Cancélala antes de editar la rutina activa.':viewingServed?labels.SLOT_ALREADY_SERVED+' Elige otro bloque.':'';
  $('edit').disabled=!!busy||viewingServed;
  $('edit-action').disabled=viewingServed||scheduled;
  $('edit').setAttribute('title',note);
  $('edit-note').textContent=note;
  $('copydays').disabled=$('defaultdays').disabled=!!busy;
 }
 $('edit-day').onchange=$('edit-hour').onchange=()=>{syncEdit();renderRoutineEditor();};
 function stop(message){
  generation++;
  if(timer!==null){unschedule(timer);timer=null;}
  mode=null;travelFinishDestination=null;if(message)status=message;
 }
 function queue(ms){
  const token=generation;
  timer=schedule(()=>{if(token!==generation)return;timer=null;tick();},ms);
 }
 function newReport(){
  report={startMoney:state.moneyCents,elapsed:0,paid:0,practice:0,secondaryPractice:0,automaticWaterMinutes:0,secondaryMinutes:{},minutes:{},missedMeals:0,walkingMeters:0,cyclingMeters:0,drivingMeters:0,autoFuelSpent:0n,busMeters:0,busWait:0,busRide:0,busFare:0n,autoBusFare:0n};
 }
 function collect(r){
  if(!report)return;
  report.elapsed+=r.elapsed;report.paid+=r.paid;report.practice+=r.practice;report.secondaryPractice+=r.secondaryPractice??0;report.automaticWaterMinutes+=r.automaticWaterMinutes??0;
  for(const [id,n] of Object.entries(r.secondaryMinutes??{}))report.secondaryMinutes[id]=(report.secondaryMinutes[id]??0)+n;
  report.walkingMeters+=r.travelMeters.walk;report.cyclingMeters+=r.travelMeters.bike;report.drivingMeters+=r.travelMeters.car??0;
  report.busMeters+=r.travelMeters.bus;report.busWait+=r.transitMinutes.wait;report.busRide+=r.transitMinutes.ride;
  report.busFare+=r.receipts.filter(e=>e.reason==='transport.fare').reduce((n,e)=>n-BigInt(e.deltaCents),0n);
  report.autoBusFare+=r.receipts.filter(e=>e.reason==='transport.fare'&&e.automatic).reduce((n,e)=>n-BigInt(e.deltaCents),0n);
  report.autoFuelSpent+=r.receipts.filter(e=>e.reason==='vehicle.fuel'&&e.automatic).reduce((n,e)=>n-BigInt(e.deltaCents),0n);
  report.missedMeals+=r.decisions.filter(d=>d.reason==='no_prepared_meal').length;
  for(const [id,n] of Object.entries(r.activityMinutes))report.minutes[id]=(report.minutes[id]??0)+n;
 }
 function apply(command){
  if(storageCurrent()===false)return {ok:false,code:'STALE_STORAGE'};
  const r=executeMinuteCommand(state,command);
  if(!r.ok){status=labels[r.code]??('No se pudo ejecutar: '+r.code);return r;}
  const scheduled=state.routineSchedule;
  state=r.state;
  if(scheduled&&!state.routineSchedule){
   routineScheduleNotice='Se aplicó «'+scheduled.name+'» a la rutina activa.';
   syncEdit();
  }
  return save()?r:{ok:false,code:'STALE_STORAGE'};
 }
 function tick(){
  if(!mode)return;
  const left=MAX_MINUTE-state.timeline.minute;
  const n=mode==='fast'?Math.min(fastChunkMinutes,target-state.timeline.minute):Number($('speed').value);
  if(left<=0){target=null;stop(labels.CLOCK_HORIZON);render();return;}
  if(!Number.isSafeInteger(n)||n<=0||(mode==='auto'&&!speeds.includes(n))){stop('Velocidad o destino temporal no válido.');render();return;}
  const r=apply({type:'routine.advance',minutes:Math.min(n,left)});
  if(!r.ok){stop();render();return;}
  collect(r);
  if(target!==null&&state.timeline.minute>=target){target=null;discardJump();}
  if(r.code==='EVENT_PENDING'||r.code==='INVITATION_PENDING'||isFoodBlock(r.code)||r.code==='CLOCK_HORIZON'){
   if(mode==='fast'&&target!==null&&(r.code==='EVENT_PENDING'||r.code==='INVITATION_PENDING')){
    recoverableJump=true;rememberJump();
   }
   stop(labels[r.code]);render();return;
  }
  if(mode==='fast'&&target===null){
   const arrivalFocus=travelFinishDestination!==null&&state.place===travelFinishDestination&&!state.timeline.activity
    &&doc.activeElement===$('status')&&!$('view-world').hidden;
   stop('Salto completado.');render();
   if(arrivalFocus&&!$('action').disabled)$('action').focus();
   return;
  }
  if(!r.elapsed){stop('El motor no ha podido avanzar.');render();return;}
  status=mode==='fast'?'Avanzando por bloques…':'Simulación automática en marcha.';
  render();queue(mode==='fast'?0:1000);
 }
 function finishMinutes(){
  const p=activityProgress(state.timeline);
  if(!p)return null;
  const a=state.timeline.activity;
  const boundary=(Math.floor(a.start/60)+1)*60;
  if(a.id==='sleep'&&a.end===boundary&&minutePlannedAt(state.week,a.start)==='sleep'){
   let end=a.end;
   for(let h=0;h<168&&end<MAX_MINUTE;h++){
    // A scheduled wake-up must not be hidden by the old recurring week.
    const queued=state.routineSchedule;
    const week=queued&&end>=queued.at?queued.week:state.week;
    if(minutePlannedAt(week,end)!=='sleep')return end-state.timeline.minute;
    end+=60;
   }
  }
  return p.remaining;
 }
 function fast(minutes,{fromAuto=false}={}){
  if(locked||recoveringJump||state.event||state.initiative?.pending||(mode!==null&&!(fromAuto&&mode==='auto')))return;
  try{target=addMinutes(state.timeline.minute,minutes);}
  catch{status=labels.CLOCK_HORIZON;render();return;}
  discardJump();
  if(mode==='auto')stop(); // invalidate the scheduled automatic tick
  newReport();mode='fast';status='Avanzando por bloques…';render();queue(0);return true;
 }
 function manual(command,{clearTarget=false}={}){
  if(locked||recoveringJump||mode)return;
  const r=apply(command);
  if(r.ok){if(clearTarget){target=null;report=null;discardJump();}else if(recoverableJump)rememberJump();status=command.type==='foodBank.enable'?'Banco de alimentos experimental activado.':command.type==='foodBank.collect'?'Recogida iniciada. Avanza el reloj para recibir los ingredientes.':command.type==='neighborhood.expandUrban'?'Cincuenta habitantes incorporados al nuevo distrito.':command.type==='neighborhood.expandCity'?'Veinticinco habitantes incorporados al distrito.':command.type==='studentEmployment.enable'?'Turnos parciales de estudiantes asignados desde este momento.':command.type==='neighborhood.expandDistrict'?'Quince habitantes incorporados al distrito.':command.type==='neighborhood.generate'?'Seis habitantes generados incorporados al barrio.':command.type==='neighborhood.enable'?'Nuevos vecinos incorporados al barrio.':command.type==='npcSocial.configure'?(command.enabled?'Encuentros autónomos entre NPC activados.':'No se iniciarán nuevos encuentros entre NPC.'):command.type==='hydration.configure'?(command.enabled?'Hidratación simultánea automática activada.':'Hidratación simultánea automática desactivada.'):command.type==='initiative.configure'?(command.enabled?'Propuestas de conversación activadas.':'Propuestas de conversación desactivadas.'):command.type==='initiative.respond'?(command.accept?'Conversación iniciada. Puedes reanudar el reloj.':'Has declinado la propuesta. Puedes continuar.'):command.type==='relationships.enable'?'Relaciones dinámicas activadas sin alterar el historial.':command.type==='encounter.start'?'Conversación iniciada. El reloj avanza para ambos.':command.type==='secondary.cancel'?(r.encounterCompleted?'Conversación terminada. La actividad principal continúa.':'Acción secundaria cancelada. La actividad principal continúa.'):command.type==='activity.cancel'||command.type==='encounter.cancel'?'Actividad cancelada.':command.type==='event.resolve'?'Decisión resuelta.':command.type.startsWith('routine.')?'Rutina guardada.':command.type.startsWith('food.')?'Configuración de alimentación guardada.':command.type==='population.enable'?'Elena y Sara ya siguen sus propias rutinas.':command.type==='transit.configure'?'Configuración de autobús guardada.':command.type==='fuel.configure'?'Configuración de repostaje guardada.':command.type==='mobility.configure'?'Preferencia de transporte guardada.':command.type==='mobility.enable'?'Red peatonal activada.':command.type==='travel.redirect'?'Destino cambiado desde la posición actual.':'Actividad iniciada. Puedes avanzar el reloj.';}
  render();return r;
 }
 function bars(id,values,names){
  $(id).replaceChildren(...Object.entries(names).map(([k,name])=>{
   const value=values[k],row=el('div',name+' '+value.toFixed(1));row.className='row';
   const p=el('progress');p.max=100;p.value=value;p.setAttribute('aria-label',name);
   if(isCriticalNeed(k,value))row.className+=' critical';
   row.append(p);return row;
  }));
 }
 const buyQuantities=()=>({rice:Number($('food-rice').value),vegetables:Number($('food-vegetables').value)});
 function renderBuy(){
  const control=$('food-buy'),note=$('food-buy-note');
  control.disabled=true;
  note.textContent='';
  if(locked||recoveringJump||state.event||state.initiative?.pending||mode!==null||state.timeline.activity||!state.food||state.place!=='work')return;
  const id='domestic.buy',params={quantities:buyQuantities()};
  const {food,timeline:{minute},place,moneyCents,monthlyPayroll}=state;
  try{
   planMinuteFood(food,id,params,minute,place,moneyCents);
  }catch(error){
   note.textContent=error.code==='INSUFFICIENT_FUNDS'?'El saldo disponible no cubre esta compra.':
    error.code==='FOOD_BASKET'?'Indica cantidades enteras para una compra válida.':
    labels[error.code]??'No se puede iniciar esta compra.';
   return;
  }
  try{
   const quote=quoteMinuteFoodCompletion(food,id,params,minute,place,moneyCents,monthlyPayroll);
   note.textContent='Compra: '+formatEuros(quote.costCents)+' € · '+duration(foodDuration(id,params))+'.';
   control.disabled=false;
  }catch(error){
   note.textContent=error.code==='INSUFFICIENT_FUNDS'?'No quedará saldo suficiente cuando termine esta compra.':
    labels[error.code]??'No se puede completar esta compra.';
  }
 }
 function automaticFoodPreview(){
  if(!state.food||locked||recoveringJump||mode!==null||state.event||state.initiative?.pending||state.timeline.activity)return '';
  const next=planFoodProvision(state,activities,minuteDurations);
  if(next?.reason!=='food_provision')return '';
  const time=duration(next.duration);
  if(next.id==='domestic.buy'){
   const {food,timeline:{minute},place,moneyCents,monthlyPayroll}=state;
   const quote=quoteMinuteFoodCompletion(food,next.id,{quantities:next.quantities},minute,place,moneyCents,monthlyPayroll);
   const {rice,vegetables}=next.quantities;
   return 'Previsión ahora: Comprar ingredientes ('+rice+' de arroz y '+vegetables+' de verduras) · '+formatEuros(quote.costCents)+' € · '+time+'.';
  }
  if(next.id==='travel')return 'Previsión ahora: Ir a '+placeName(next.destination)+' · '+time+'. La compra o la preparación se estimarán al llegar.';
  if(next.id==='domestic.store')return 'Previsión ahora: Guardar la compra · '+time+'.';
  if(next.id==='domestic.cook')return 'Previsión ahora: Cocinar '+next.quantity+(next.quantity===1?' ración':' raciones')+' · '+time+' · sin coste adicional.';
  return '';
 }
 function renderCook(){
  const control=$('food-cook'),note=$('food-cook-note');
  control.disabled=true;
  note.textContent='';
  if(locked||recoveringJump||state.event||state.initiative?.pending||mode!==null||state.timeline.activity||!state.food||state.place!=='home')return;
  const id='domestic.cook',params={quantity:Number($('food-cook-quantity').value)};
  const {food,timeline:{minute},place,moneyCents,monthlyPayroll}=state;
  try{
   planMinuteFood(food,id,params,minute,place,moneyCents);
  }catch(error){
   note.textContent=error.code==='FOOD_BATCH'?'Indica un número entero de raciones válido.':
    error.code==='FOOD_STOCK'?'No hay ingredientes para ese número de raciones.':
    labels[error.code]??'No se puede iniciar este lote.';
   return;
  }
  try{
   quoteMinuteFoodCompletion(food,id,params,minute,place,moneyCents,monthlyPayroll);
   note.textContent='Tiempo de preparación: '+duration(foodDuration(id,params))+'.';
   control.disabled=false;
  }catch(error){
    note.textContent=error.code==='FOOD_STOCK'?(params.quantity>1?'Algún ingrediente caducará antes de terminar el lote. Prueba con menos raciones.':'Algún ingrediente caducará antes de terminar la ración. Repón el ingrediente antes de cocinar.'):
    labels[error.code]??'No se puede completar este lote.';
  }
 }
 function render(){
  const time=clockParts(state.timeline.minute),date=new Date(Date.UTC(2030,0,1)+state.timeline.minute*60000);
  $('clock').textContent=dayNames[time.dayIndex]+' '+date.toISOString().split('T')[0]+' · '+hhmm(time.hour,time.minute);
  $('money').textContent=formatEuros(state.moneyCents)+' €';$('place').textContent=placeName(state.place);
  const a=state.timeline.activity,p=activityProgress(state.timeline);
  $('active').textContent=a?activities[a.id].label+(a.id==='travel'?' → '+placeName(a.destination):a.id==='conversation'?' con '+perceivedNpcName(state,state.encounters.active.npcId):''):'Sin actividad en curso';
  $('progress').max=p?p.duration:1;$('progress').value=p?p.elapsed:0;
  $('remaining').textContent=p?duration(p.remaining)+' restantes de '+duration(p.duration):'La rutina elegirá la próxima actividad al avanzar.';
  if(a?.route){const route=walkingProgress(a.route,p.elapsed);$('remaining').textContent+=' · '+route.remainingMeters+' m '+travelLabel(a.route.mode);
   if(a.route.mode==='bus')$('remaining').textContent+=' · '+({walk:'A pie',wait:'Esperando en la parada',ride:a.transitFarePaid?'A bordo':'Listo para subir',dwell:'En una parada'}[route.phase]??'Llegada');}
  const pending=!!state.event,offer=state.initiative?.pending,busy=locked||recoveringJump||pending||!!offer||mode!==null;
  $('status').textContent=status+(target===null?'':' · Salto pendiente: '+duration(target-state.timeline.minute));
  $('storage-warning').textContent=storageWarning;
  const retry=$('retry-save');
  retry.hidden=!unsaved||locked;retry.disabled=retry.hidden||recoveringJump||mode!==null;
  const recovery=$('recovery-save');recovery.hidden=!unsaved;recovery.disabled=recovery.hidden||recoveringJump||mode!==null;
  $('reset').disabled=staleStorage;
  for(const id of ['auto','plus1','plus5','hour','day','week'])$(id).disabled=busy||state.timeline.minute===MAX_MINUTE;
  $('pause').disabled=mode===null;
  $('finish').disabled=locked||recoveringJump||pending||!!offer||mode==='fast'||!a;
  $('finish').textContent=a?.id==='sleep'?'Hasta despertar':'Hasta terminar actividad';
  $('resume').disabled=busy||target===null;$('cancel').disabled=busy||!a||!canCancelTravel(state);
  const secondary=a?.secondary;
  $('secondary-water').disabled=busy||!secondaryAvailable(state,'water');
  $('secondary-cancel').hidden=!secondary;$('secondary-cancel').disabled=busy||!secondary;
  $('secondary-status').textContent=secondary?(secondary.id==='water'?'Bebiendo agua':'Conversando con '+perceivedNpcName(state,state.encounters.active.npcId))+' · '+duration(secondary.end-state.timeline.minute)+' restantes (simultáneos).':a?'Sin acción secundaria.':'';
  $('event').hidden=!pending;
  $('event-text').textContent=pending?(state.event==='project'?'Sara propone un proyecto.':'Sesión especial de judo.')+' ¿Invertir '+formatEuros(economyRules.opportunityCost)+' €?':'';
  $('accept').disabled=locked||recoveringJump||!pending||!canAfford(state.moneyCents,economyRules.opportunityCost);
  $('reject').disabled=locked||recoveringJump||!pending;
  $('invitation').hidden=!offer;
  $('invitation-text').textContent=offer?perceivedNpcName(state,offer.npcId)+' te propone conversar durante '+offer.duration+' min'+(offer.mode==='secondary'?' sin detener vuestra actividad. El salario no cambia; la atención se comparte.':'.')+' ¿Te apetece?':'';
  $('invitation-accept').disabled=$('invitation-decline').disabled=locked||recoveringJump||!!mode||!offer;
  const choiceId=$('action').value,choice=activities[choiceId],wrong=!!choice&&!activityAllowedAtPlace(state,choiceId,choice);
  const prepared=state.food!=null&&$('action').value==='eat';
  const affordable=choice&&(prepared?preparedPortionsAt(state.food,state.timeline.minute+minuteDurations.eat)>0:canAfford(state.moneyCents,choice.costCents??'0'));
  $('start').disabled=busy||!!a||!choice||wrong||!affordable;
  const walking=state.mobility!=null,walkingTrip=walking&&a?.id==='travel';
  $('npc-social-toggle').disabled=busy||!state.relationships;
  $('npc-social-toggle').textContent=state.npcSocial?.enabled?'Desactivar encuentros autónomos entre NPC':'Activar encuentros autónomos entre NPC';
  $('npc-social-status').textContent=!state.relationships?'Activa primero las relaciones dinámicas.':state.npcSocial?.enabled?'Los NPC pueden desarrollar vínculos entre ellos sin pedirte permiso.':'No se iniciarán encuentros autónomos entre NPC.';
  $('hydration-toggle').disabled=busy;
  $('hydration-toggle').textContent=state.automaticHydration?'Desactivar hidratación simultánea automática':'Activar hidratación simultánea automática';
  $('hydration-status').textContent=state.automaticHydration?'Autocuidado compatible activo para Alex y los NPC.':'Hidratación simultánea solo manual.';
  $('initiative-secondary-toggle').disabled=busy||!state.initiative?.enabled||!!state.encounters?.active;
  $('initiative-secondary-toggle').textContent=state.initiative?.duringActivities?'Desactivar propuestas durante actividades':'Permitir propuestas durante actividades compatibles';
  $('initiative-secondary-status').textContent=state.initiative?.enabled&&state.initiative?.duringActivities?'También pueden proponerte conversar sin parar una actividad compatible.':'Las propuestas se limitan al tiempo libre.';
  $('initiative-toggle').disabled=busy||!state.relationships||!!state.encounters?.active;
  $('initiative-toggle').textContent=state.initiative?.enabled?'Desactivar propuestas de conversación':'Activar propuestas de conversación';
  $('initiative-status').textContent=!state.relationships?'Activa primero las relaciones dinámicas.':state.initiative?.enabled?'Iniciativa de NPC activa. Tú decides si aceptas.':'Iniciativa de NPC desactivada.';
  $('relationships-enable').hidden=!state.population||!!state.relationships;$('relationships-enable').disabled=busy||!!a||!state.population||!!state.relationships;
  $('relationships-status').textContent=state.relationships?'Relaciones dinámicas activas. La cercanía evoluciona con el reloj y los encuentros.':state.population?'Puedes activar los vínculos dinámicos desde este momento, conservando el historial.':'Activa primero la población autónoma.';
  $('neighborhood-enable').hidden=neighborhoodEnabled(state.population);$('neighborhood-enable').disabled=busy||!!a||!state.relationships||neighborhoodEnabled(state.population);
  $('neighborhood-status').textContent=neighborhoodEnabled(state.population)?'Barrio ampliado. Los vecinos siguen sus propias rutinas.':!state.relationships?'Activa primero la población y las relaciones dinámicas.':'Puedes incorporar dos vecinos sin reiniciar la partida.';
  $('generated-enable').hidden=generatedNeighborhoodEnabled(state.population);
   $('generated-enable').disabled=busy||!!a||!state.relationships||!neighborhoodEnabled(state.population)||generatedNeighborhoodEnabled(state.population);
   $('generated-status').textContent=generatedNeighborhoodEnabled(state.population)?'Primera ampliación completada. Identidades persistentes.':neighborhoodEnabled(state.population)?'Ampliación experimental: incorpora seis habitantes generados con viviendas y agendas propias.':'Incorpora primero los dos vecinos iniciales.';
   $('district-enable').hidden=districtPopulationEnabled(state.population);
   $('district-enable').disabled=busy||!!a||!state.relationships||!generatedNeighborhoodEnabled(state.population)||districtPopulationEnabled(state.population);
   $('district-status').textContent=districtPopulationEnabled(state.population)?'Primera ampliación del distrito completada.':generatedNeighborhoodEnabled(state.population)?'Ampliación experimental: incorpora 15 habitantes adicionales con domicilios y puestos asignados.':'Amplía primero a 10 NPC autónomos.';
   $('student-employment-enable').hidden=studentEmploymentEnabled(state.population);
   $('student-employment-enable').disabled=busy||!!a||!state.relationships||!districtPopulationEnabled(state.population)||studentEmploymentEnabled(state.population);
   $('student-employment-status').textContent=studentEmploymentEnabled(state.population)?'Empleos parciales activos: turnos de hasta 20 h semanales, con salario por trabajo efectivo.':districtPopulationEnabled(state.population)?'Prueba experimental: compatibilizar estudios con turnos remunerados. Se ajustarán las rutinas de los estudiantes, no los ahorros ni el historial.':'Disponible tras ampliar el distrito a 25 NPC.';
   $('city-enable').hidden=cityPopulationEnabled(state.population);
   $('city-enable').disabled=busy||!!a||!state.relationships||!districtPopulationEnabled(state.population)||!studentEmploymentEnabled(state.population)||cityPopulationEnabled(state.population);
   $('urban-enable').hidden=urbanPopulationEnabled(state.population);
   $('urban-enable').disabled=busy||!!a||!state.relationships||!cityPopulationEnabled(state.population)||!studentEmploymentEnabled(state.population)||urbanPopulationEnabled(state.population);
   $('urban-status').textContent=urbanPopulationEnabled(state.population)?'100 NPC autónomos activos en seis bloques.':cityPopulationEnabled(state.population)?'Incorpora 50 habitantes con horarios escalonados y nuevos centros de trabajo, estudio y ocio.':'Disponible tras ampliar el distrito a 50 NPC.';
   $('city-status').textContent=cityPopulationEnabled(state.population)?'Primera ampliación a 50 NPC completada.':studentEmploymentEnabled(state.population)?'Incorpora 25 habitantes con sus propios domicilios, estudios y turnos remunerados.':'Amplía primero a 25 NPC y asigna empleos parciales.';
   $('population-enable').hidden=!!state.population;$('population-enable').disabled=busy||!!a||!walking||!!state.population;
  $('population-status').textContent=state.population?'Población autónoma activa: '+activePopulationIds(state.population).length+' personajes. Comparten el reloj de Alex.':!walking?'Activa primero la red peatonal.':'Elena y Sara aún no tienen rutinas simuladas. Puedes activarlas sin reiniciar.';
  const selected=$('destination').value,bikeHere=bicycleAvailable(state),bike=currentBicyclePosition(state),carHere=carAvailable(state),carPosition=currentCarPosition(state),car=state.mobility?.car;
  const requestedMode=$('travel-mode').value;
  const selectedMode=walkingTrip?a.route.mode:walking&&requestedMode==='bus'?'bus':carHere&&requestedMode==='car'?'car':bikeHere&&requestedMode==='bike'?'bike':'walk';
  $('travel-mode').value=selectedMode;
  $('travel-mode').disabled=busy||!!a||!walking;
  for(const opt of $('travel-mode').children)opt.disabled=opt.value==='car'?!carHere:opt.value==='bike'?!bikeHere:false;
  let walkQuote=null,travelError='';
  if(walking){
   try{if(walkingTrip&&a.route.mode==='bus'){if(selected===a.destination)walkQuote=a.route;else travelError=labels.BUS_REDIRECT;}else walkQuote=quotePhysicalTravel(state,selected,selectedMode);}
   catch(e){
    travelError=selectedMode==='bus'&&e.code==='INSUFFICIENT_FUNDS'
     ? 'No tienes saldo para el billete de '+formatEuros(busRules.fareCents)+' €. Puedes elegir A pie.'
     : selectedMode==='car'&&e.code==='INSUFFICIENT_FUEL'&&!walkingTrip
      ? labels.INSUFFICIENT_FUEL+' Puedes elegir A pie.'
      : labels[e.code]??('No se puede realizar este trayecto: '+e.code);
   }
  }
  const bikeStatus=!bike?'No tienes bicicleta. Puedes comprar una en Economía.':walkingTrip&&a.route.mode==='bike'?'Bicicleta en uso.':bikeHere?'Bicicleta disponible en tu ubicación.':'Bicicleta aparcada: '+placeName(bike.node)+(bike.node?'':' (consulta el marcador del mapa)')+'.';
  $('bicycle-status').textContent=bikeStatus;
  $('bicycle-info').textContent=bikeStatus+' Precio: '+formatEuros(bicycleRules.costCents)+' € · Compra de '+bicycleRules.purchaseMinutes+' minutos en el comercio.';
  $('bicycle-buy').disabled=busy||!!a||!walking||!!bike||state.place!==bicycleRules.shop||!canAfford(state.moneyCents,bicycleRules.costCents);
  const carStatus=!car?'Sin coche.':walkingTrip&&a.route.mode==='car'?'Coche en uso.':carHere?'Coche disponible aquí.':'Coche estacionado: '+placeName(carPosition.node)+'.';
  $('car-status').textContent=carStatus+(car?' Depósito: '+fuelText(car.fuelMicrolitres):'');
  $('car-info').textContent=$('car-status').textContent+' Precio: '+formatEuros(carRules.costCents)+' € · Compra de '+carRules.purchaseMinutes+' minutos en el comercio.';
  $('car-buy').disabled=busy||!!a||!walking||!!car||state.place!==carRules.shop||!canAfford(state.moneyCents,carRules.costCents);
  const fuelAvailable=!!car&&carHere&&state.place===carRules.fuelStation;
  let fuelQuote=null,fuelError='';
  if(car){
   try{fuelQuote=quoteCarRefuel(car,Number($('car-litres').value));}
   catch(e){fuelError=labels[e.code]??e.code;}
  }
  $('car-litres').disabled=busy||!!a||!fuelAvailable;
  $('car-refuel').disabled=busy||!!a||!fuelAvailable||!fuelQuote||!canAfford(state.moneyCents,fuelQuote.costCents);
  $('car-fuel-quote').textContent=!fuelAvailable?'Para repostar, lleva tu coche al comercio.':fuelError||('Coste: '+formatEuros(fuelQuote.costCents)+' € · '+carRules.refuelMinutes+' min.');
  $('travel').disabled=busy||!!a||(walking?!walkQuote?.duration:selected===state.place);
  $('redirect').hidden=!walkingTrip||a.route.mode==='bus';$('redirect').disabled=busy||!walkingTrip||a.route.mode==='bus'||!walkQuote?.duration||selected===a?.destination;
  const busRoute=walkingTrip&&a.route.mode==='bus'?a.route:walkQuote?.mode==='bus'?walkQuote:null;
  $('travel').setAttribute('aria-describedby',busRoute?'m-travel-quote m-bus-info':'m-travel-quote');
  $('bus-info').textContent=!walking?'':busRoute?'L1 · Subida: '+placeName(busRoute.boardStop)+' '+minuteLabel(busRoute.boardMinute)+' · Bajada: '+placeName(busRoute.alightStop)+' '+minuteLabel(busRoute.alightMinute)+' · A pie: '+busRoute.walkMinutes+' min · Espera: '+busRoute.waitMinutes+' min · Autobús: '+busRoute.rideMinutes+' min · Billete: '+formatEuros(busRoute.fareCents)+' €'+(walkingTrip&&a.route.mode==='bus'?(a.transitFarePaid?' (pagado)':' (pendiente de subir)'):''):
   'L1 · Casa – Comercio – Biblioteca – Dojo · Cada '+busRules.headwayMinutes+' min desde las 06:00 (últimas salidas terminales 22:40/22:50) · '+formatEuros(busRules.fareCents)+' € por viaje.';
  $('mobility-enable').hidden=walking;$('mobility-enable').disabled=busy||!!a||walking;
  const preference=transportPreference(state);
  const fuelPolicy=fuelPolicyAt(state),fuelBlocked=busy||!!a||!car;
  $('auto-fuel-mode').disabled=$('auto-fuel-budget').disabled=$('auto-fuel-save').disabled=fuelBlocked;
  const fuelInfo=!car?'Compra un coche para configurar su repostaje.':
   (fuelPolicy.enabled?'Repostaje automático activo.':'Repostaje manual.')+' Gastado esta semana: '+formatEuros(fuelPolicy.spentCents)+' € de '+formatEuros(fuelPolicy.budgetCents)+' €. Reserva de vivienda y alimentación: '+formatEuros(essentialReserveCents(state))+' €. Umbral habitual: '+fuelText(autoFuelRules.lowMicrolitres)+'; objetivo: '+fuelText(autoFuelRules.targetMicrolitres)+'. Consumo potencial de las próximas 24 h: '+fuelText(forecastFuelDemand(state,activities))+'.';
  $('auto-fuel-info').textContent=fuelInfo+(fuelPolicy.enabled&&preference==='walk'?' El modo siempre a pie suspende el repostaje automático.':'');
  const busPolicy=busPolicyAt(state);
  $('auto-bus-mode').disabled=$('auto-bus-budget').disabled=$('auto-bus-save').disabled=busy||!!a||!walking;
  $('auto-bus-info').textContent=!walking?'Activa primero la red peatonal.':(busPolicy.enabled?'Autobús automático permitido.':'Billetes solo manuales.')+' Gastado esta semana: '+formatEuros(busPolicy.spentCents)+' € de '+formatEuros(busPolicy.budgetCents)+' €. Reserva de vivienda y alimentación: '+formatEuros(essentialReserveCents(state))+' €.'+(busPolicy.enabled&&preference==='walk'?' El modo siempre a pie suspende el autobús automático.':'');
  $('auto-transport').value=preference;$('auto-transport').disabled=busy||!!a||!walking;
  const bikeAvailability=!bike?'Sin bicicleta propia.':bikeHere?'Bicicleta disponible aquí.':'Bicicleta aparcada en otro lugar.';
  const carAvailability=!car?'Sin coche propio.':carHere?'Coche disponible aquí.':'Coche estacionado en otro lugar.';
  $('auto-transport-info').textContent=!walking?'Activa primero la red peatonal.':preference==='walk'?'Las rutinas y compras automáticas siempre irán a pie.':
   (preference==='prefer_car'?'Se preferirá el coche cuando ahorre tiempo y su consumo lo justifique.':'Se usará la bicicleta cuando ahorre tiempo; el coche se reserva para llegar a tiempo o trayectos largos.')+
   ' '+bikeAvailability+' '+carAvailability+' No se conducirán rutas sin acceso o sin combustible para regresar a repostar.'+(busPolicy.enabled?' Se compara también el horario y coste del autobús.':'');
  $('mobility-status').textContent=walking?'Red peatonal activa · 4,8 km/h · distancias de la red del barrio.':'Partida anterior: desplazamientos fijos de 30 minutos. Actualiza la movilidad cuando no haya una actividad en curso.';
  $('action-note').textContent=wrong?'Esta actividad requiere: '+placeName(requiredActivityPlace(state,choiceId,choice)):!affordable?(prepared?'No hay raciones preparadas.':'No hay fondos suficientes.'):'Las acciones iniciadas avanzan con el reloj.';
  renderRoutineEditor(time);
  renderRoutineSchedule();
  const needs=readMinuteNeeds(state.needs);
  const urgent=Object.keys(needLabels).filter(key=>isCriticalNeed(key,needs[key])).map(key=>urgencyLabels[key]).join(' · ');
  const urgentStatus=$('urgent-needs');
  if(urgentStatus.textContent!==urgent)urgentStatus.textContent=urgent;

  bars('needs',needs,needLabels);bars('world-needs',needs,needLabels);bars('skills',state.skills,skillLabels);
  $('plan').textContent='Plan actual: '+activities[minutePlannedAt(state.week,state.timeline.minute)].label;
  $('world-plan').textContent=$('plan').textContent;
  const food=state.food;
  $('economy-info').replaceChildren(el('p','Saldo disponible: '+formatEuros(state.moneyCents)+' €'),el('p','Salario por hora: '+formatEuros(economyRules.hourlyWage)+' €'),...monthlyPayrollLines(state).map(line=>el('p',line)),el('p','Gastos de vivienda diarios: '+formatEuros(economyRules.dailyHousing)+' €'),el('p',food?'Las raciones preparadas no tienen un coste adicional al consumirlas.':'Comida de coste directo: '+formatEuros(economyRules.mealCost)+' € por ración.'));
  $('food-enable').hidden=!!food;$('food-enable').disabled=busy||!!a||!!food;
  $('food-config').hidden=!food;$('food-save').disabled=busy||!!a||!food;
  $('food-target').disabled=$('food-budget').disabled=$('food-mode').disabled=busy||!!a||!food;
  const foodConfigReason=!food?'':locked?'Recupera el guardado antes de cambiar el menú.':
   pending?'Resuelve la decisión pendiente antes de cambiar el menú.':
   offer?'Responde a la propuesta pendiente antes de cambiar el menú.':
   recoveringJump||mode!==null?'Detén o espera a que termine el avance antes de cambiar el menú.':
   a?.id==='domestic.cook'?'Termina o cancela la cocina antes de cambiar el menú.':
   a?'Termina o cancela la actividad antes de cambiar el menú.':'';
  if(foodConfigNote.textContent!==foodConfigReason)foodConfigNote.textContent=foodConfigReason;
  foodConfigNote.hidden=!foodConfigReason;
  $('food-rice').disabled=$('food-vegetables').disabled=$('food-cook-quantity').disabled=busy||!!a||!food;
  renderBuy();
  $('food-store').disabled=busy||!!a||!food||state.place!=='home'||foodQuantity(food,'bag')===0;
  renderCook();
  const bank=state.foodBank;
  $('aid-enable').hidden=!!bank;$('aid-enable').disabled=busy||!!a||!food||!state.mobility||!!bank;
  const currentMinute=state.timeline.minute, atBank=!!bank&&state.place===bank.place;
  const serviceOpen=!!bank&&foodAidServiceOpen(bank.rules,currentMinute);
  const cooldown=bank?foodAidCooldownRemaining(bank,'p',currentMinute):0;
  const eligibility=bank?foodAidEligibility(bank,state):null;
  // Match the visible explanation before a click; actual eligibility and
  // shared stock are still revalidated by the engine before any debit.
  $('aid-collect').hidden=!bank;$('aid-collect').disabled=busy||!!a||!atBank||!serviceOpen||cooldown>0||!eligibility?.eligible;
  if(bank){
   const rules=bank.rules,clockText=n=>hhmm(Math.floor(n/60),n%60);
   const lines=['Banco de alimentos · '+clockText(rules.openMinute)+'–'+clockText(rules.closeMinute)+' · '+rules.visitMinutes+' min de recogida.',
    'Lote: ingredientes para '+rules.packagePortions+' raciones. Hay que transportarlos a casa y cocinarlos.',
    eligibility.eligible?'Puedes solicitar ayuda según tus provisiones y efectivo.':labels[eligibility.reason]??'Sin derecho a recogida por ahora.'];
   if(cooldown>0)lines.push('Espera entre recogidas: faltan '+duration(cooldown)+'. Después comprueba horario y disponibilidad.');
   if(atBank){
    lines.push('Existencias presentes: '+bankStock(bank,'rice')+' de arroz y '+bankStock(bank,'vegetables')+' de verduras.');
    if(!serviceOpen)lines.push(currentMinute%MINUTES_PER_DAY<rules.openMinute
     ? 'Ahora está cerrado; abre a las '+clockText(rules.openMinute)+'.'
     : 'Ya no da tiempo a terminar la recogida antes del cierre de hoy.');
   }
   else{
    lines.push('Para solicitarla, camina al banco desde el mapa. Las existencias son compartidas y pueden agotarse; no se reservan al salir.');
    if(!a&&state.mobility){
     try{
      const quote=quotePhysicalTravel(state,bank.place,'walk');
      const now=state.timeline.minute, dayStart=now-now%MINUTES_PER_DAY;
      const arrival=addMinutes(now,quote.duration), opening=dayStart+rules.openMinute, closing=dayStart+rules.closeMinute;
      const collectionStart=Math.max(arrival,opening);
      if(collectionStart+rules.visitMinutes>closing||!foodAidServiceOpen(rules,collectionStart))lines.push('Si sales ahora a pie, no hay tiempo para terminar la recogida antes del cierre de hoy.');
      else{
       lines.push('A pie: '+quote.duration+' min. Llegada estimada a las '+clockText(arrival-dayStart)+'.');
       if(arrival<opening)lines.push('Al llegar, tendrás que esperar hasta las '+clockText(rules.openMinute)+'.');
      }
     }catch{lines.push('No se pudo calcular una ruta a pie desde aquí.');}
    }
   }
   $('aid-status').replaceChildren(...lines.map(line=>el('p',line)));
  }else $('aid-status').textContent='Prueba experimental de recogida manual.';
  const foodAlert=$('food-alert');
  foodAlert.hidden=!food||preparedPortionsAt(food,state.timeline.minute+minuteDurations.eat)>0||needs.satiety>=25;
  foodAlert.textContent=foodAlert.hidden?'':'Hambre alta y sin raciones disponibles. Revisa las existencias, el presupuesto y el tiempo para cocinar en Economía.';
  const foodStatus=$('food-status');
  if(food){
   const ready=preparedPortions(food),remaining=BigInt(food.budgetCents)-BigInt(food.weekSpentCents);
   const preview=shell.getView()==='economy'?automaticFoodPreview():'';
   foodStatus.replaceChildren(
    el('p','Menú '+(food.mode==='automatic'?'automático':'manual')+' · Objetivo: '+food.target+' raciones por lote'),
    el('p','Nevera: '+foodQuantity(food,'fridge','meal')+' · Congelador: '+foodQuantity(food,'freezer','meal')+' · Total preparado: '+ready),
    el('p','Bolsa: '+foodQuantity(food,'bag')+' ingredientes · Despensa: '+foodQuantity(food,'pantry')+' ingredientes'),
    el('p','Presupuesto semanal: '+formatEuros(food.budgetCents)+' € · Gastado: '+formatEuros(food.weekSpentCents)+' €'),
    ...(preview?[el('p',preview)]:[]),
    el('p','Raciones cocinadas: '+food.cooked+' · Consumidas: '+food.eaten+' · Desechadas: '+food.homeWaste.meal),
    el('p',ready?'Hay raciones disponibles.':remaining<=0n?'Sin raciones; presupuesto agotado.':food.mode==='manual'?'Sin raciones; utiliza las acciones manuales.':'Sin raciones; la rutina buscará ingredientes y tiempo para cocinar.'));
  }else foodStatus.textContent='Modo de coste directo. Activa el menú para probar la compra y preparación reales; el hogar empieza sin ingredientes ni raciones.';

  shell.refresh(state,walkQuote,travelError);
  const blocks=[];
  state.week[time.dayIndex].forEach((id,h)=>{const last=blocks.at(-1);if(last?.id===id)last.end=h+1;else blocks.push({id,start:h,end:h+1});});
  $('agenda').replaceChildren(...blocks.map(b=>{
   const n=el('li',hhmm(b.start)+'–'+hhmm(b.end)+' · '+activities[b.id].label);
   if(time.hour>=b.start&&time.hour<b.end)n.className='current-slot';return n;
  }));
  $('summary').textContent=report?duration(report.elapsed)+' simulados · '+duration(report.paid)+' remunerados · '+duration(report.practice)+' de práctica · Saldo: '+formatEuros((BigInt(state.moneyCents)-BigInt(report.startMoney)).toString())+' €'+(report.walkingMeters?' · Caminado: '+(report.walkingMeters/1000).toLocaleString('es-ES',{maximumFractionDigits:2})+' km':'')+(report.cyclingMeters?' · Bicicleta: '+(report.cyclingMeters/1000).toLocaleString('es-ES',{maximumFractionDigits:2})+' km':'')+(report.drivingMeters?' · Coche: '+(report.drivingMeters/1000).toLocaleString('es-ES',{maximumFractionDigits:2})+' km · Combustible: '+fuelText(carFuelRequired(report.drivingMeters))+' (valor '+(carFuelRequired(report.drivingMeters)*carRules.priceCentsPerLitre/microlitresPerLitre/100).toLocaleString('es-ES',{style:'currency',currency:'EUR'})+')':'')+(report.busMeters||report.busWait||report.busRide||report.busFare?' · Autobús: '+(report.busMeters/1000).toLocaleString('es-ES',{maximumFractionDigits:2})+' km · Espera: '+duration(report.busWait)+' · A bordo: '+duration(report.busRide)+' · Billetes: '+formatEuros(report.busFare.toString())+' €':'')+(report.autoBusFare?' · Billetes automáticos: '+formatEuros(report.autoBusFare.toString())+' €':'')+(report.autoFuelSpent?' · Repostaje automático: '+formatEuros(report.autoFuelSpent.toString())+' €':'')+(report.secondaryMinutes.water?' · Agua simultánea: '+duration(report.secondaryMinutes.water):'')+(report.automaticWaterMinutes?' · Agua automática: '+duration(report.automaticWaterMinutes):'')+(report.secondaryMinutes.conversation?' · Conversación simultánea: '+duration(report.secondaryMinutes.conversation)+' · Práctica social adicional: '+duration(report.secondaryPractice):'')+(report.missedMeals?' · Bloques sin raciones: '+report.missedMeals:''):'Todavía no hay un avance que resumir.';
  $('breakdown').replaceChildren(...Object.entries(report?.minutes??{}).map(([id,n])=>el('li',activities[id].label+': '+duration(n))));
  $('log').replaceChildren(...state.log.map(line=>el('p',line)));
 }
 const shell=mountMinuteShell({doc,getState:()=>state,render,
  getAvailability:(id,mode)=>mode==='secondary'?secondaryEncounterAvailability(state,id):encounterAvailability(state,id,activities,minuteDurations),
  isBusy:()=>locked||recoveringJump||!!state.event||!!state.initiative?.pending||mode!==null,
  onTalk:(npcId,duration,mode)=>manual({type:'encounter.start',npcId,duration,...(mode==='secondary'?{mode}:{})},{clearTarget:true})});
 const openEconomy=$('tab-economy').onclick;
 $('tab-economy').onclick=()=>{openEconomy();render();};
 $('talk-duration').onchange=$('talk-mode').onchange=render;
 $('action').onchange=$('destination').onchange=$('travel-mode').onchange=$('car-litres').onchange=render;
 for(const [id,n] of [['plus1',1],['plus5',5],['hour',60],['day',1440],['week',10080]])$(id).onclick=event=>{
  // A fast jump disables its own trigger. Preserve a visible keyboard focus
  // on the live status, without stealing focus if the user later navigates.
  const moveFocus=event?.detail===0&&doc.activeElement===$(id);
  if(fast(n)&&moveFocus)$('status').focus();
 };
 $('finish').onclick=event=>{
  const minutes=finishMinutes(),activity=state.timeline.activity;
  const destination=event?.detail===0&&doc.activeElement===$('finish')&&activity?.id==='travel'
   ? activity.destination : null;
  if(minutes!==null&&fast(minutes,{fromAuto:true})&&destination!==null){
   // A stable focus while the button is disabled. A pause or a newer save
   // leaves focus here; arrivals only hand it on if the user hasn't moved.
   travelFinishDestination=destination;$('status').focus();
  }
 };
 $('auto').onclick=()=>{if(locked||recoveringJump||mode||state.event||state.initiative?.pending)return;target=null;discardJump();newReport();mode='auto';status='Simulación automática en marcha.';render();queue(1000);};
 $('pause').onclick=()=>{stop('Simulación pausada.');render();};
 $('resume').onclick=event=>{
  if(locked||recoveringJump||mode||state.event||state.initiative?.pending||target===null)return;
  const moveFocus=event?.detail===0&&doc.activeElement===$('resume');
  discardJump();if(!report)newReport();mode='fast';status='Reanudando salto…';render();
  if(moveFocus)$('status').focus();
  queue(0);
 };
 $('start').onclick=()=>manual({type:'activity.start',id:$('action').value},{clearTarget:true});
 // A focused command becomes disabled on success; give keyboard or
 // assistive-technology activation a visible next control instead of BODY.
 $('travel').onclick=event=>{
  const moveFocus=event?.detail===0&&doc.activeElement===$('travel');
  const r=manual({type:'activity.start',id:'travel',destination:$('destination').value,mode:$('travel-mode').value},{clearTarget:true});
  if(moveFocus&&r?.ok&&!$('finish').disabled)$('finish').focus();
 };
 $('bicycle-buy').onclick=()=>manual({type:'activity.start',id:'bicycle.buy'},{clearTarget:true});
 $('car-buy').onclick=()=>manual({type:'activity.start',id:'car.buy'},{clearTarget:true});
 $('car-refuel').onclick=()=>manual({type:'activity.start',id:'car.refuel',litres:Number($('car-litres').value)},{clearTarget:true});
 $('redirect').onclick=()=>manual({type:'travel.redirect',destination:$('destination').value},{clearTarget:true});
 $('npc-social-toggle').onclick=()=>manual({type:'npcSocial.configure',enabled:!state.npcSocial?.enabled});
 $('hydration-toggle').onclick=()=>manual({type:'hydration.configure',enabled:!state.automaticHydration});
 $('initiative-secondary-toggle').onclick=()=>manual({type:'initiative.configure',enabled:true,duringActivities:!state.initiative?.duringActivities});
 $('initiative-toggle').onclick=()=>manual({type:'initiative.configure',enabled:!state.initiative?.enabled});
 // A successful answer hides its focused control. Resume is the next
 // actionable step when a jump remains; otherwise use the live status.
 function resolveDecision(event,id,panel,command){
  const moveFocus=event?.detail===0&&doc.activeElement===$(id)&&!$(panel).hidden;
  const r=manual(command);
  if(moveFocus&&r?.ok&&$(panel).hidden){
   ($('resume').disabled?$('status'):$('resume')).focus();
  }
 }
 $('invitation-accept').onclick=event=>resolveDecision(event,'invitation-accept','invitation',{type:'initiative.respond',accept:true});
 $('invitation-decline').onclick=event=>resolveDecision(event,'invitation-decline','invitation',{type:'initiative.respond',accept:false});
 $('relationships-enable').onclick=()=>manual({type:'relationships.enable'},{clearTarget:true});
 $('neighborhood-enable').onclick=()=>manual({type:'neighborhood.enable'},{clearTarget:true});
  $('generated-enable').onclick=()=>manual({type:'neighborhood.generate'},{clearTarget:true});
  $('district-enable').onclick=()=>manual({type:'neighborhood.expandDistrict'},{clearTarget:true});
  $('student-employment-enable').onclick=()=>manual({type:'studentEmployment.enable'},{clearTarget:true});
  $('city-enable').onclick=()=>manual({type:'neighborhood.expandCity'},{clearTarget:true});
  $('urban-enable').onclick=()=>manual({type:'neighborhood.expandUrban'},{clearTarget:true});
 $('population-enable').onclick=()=>manual({type:'population.enable'},{clearTarget:true});
 $('mobility-enable').onclick=()=>manual({type:'mobility.enable'},{clearTarget:true});
 $('auto-fuel-save').onclick=()=>{try{const budgetCents=parseEuros($('auto-fuel-budget').value);const r=manual({type:'fuel.configure',enabled:$('auto-fuel-mode').value==='auto',budgetCents});if(r?.ok)syncFuel();}catch{status=labels.INVALID_FUEL_POLICY;render();}};
 $('auto-bus-save').onclick=()=>{try{const budgetCents=parseEuros($('auto-bus-budget').value);const r=manual({type:'transit.configure',enabled:$('auto-bus-mode').value==='auto',budgetCents});if(r?.ok)syncBus();}catch{status=labels.INVALID_BUS_POLICY;render();}};
 $('auto-transport').onchange=()=>manual({type:'mobility.configure',preference:$('auto-transport').value});
 $('secondary-water').onclick=()=>manual({type:'secondary.start',id:'water'});
 $('secondary-cancel').onclick=event=>{
  const moveFocus=event?.detail===0&&doc.activeElement===$('secondary-cancel');
  const r=manual({type:'secondary.cancel'});
  if(moveFocus&&r?.ok)$('status').focus();
 };
 $('cancel').onclick=event=>{
  const moveFocus=event?.detail===0&&doc.activeElement===$('cancel')&&state.timeline.activity?.id==='travel';
  const r=manual({type:'activity.cancel'});
  if(moveFocus&&r?.ok&&!$('destination').disabled)$('destination').focus();
 };
 $('accept').onclick=event=>resolveDecision(event,'accept','event',{type:'event.resolve',accept:true});
 $('reject').onclick=event=>resolveDecision(event,'reject','event',{type:'event.resolve',accept:false});
 // Applying a saved week is explicit and durable. Unlike ordinary ticking,
 // a failed storage write must not publish the new calendar in memory.
 function applicationAvailability({allowPausedJump=false}={}){
  if(disposed||locked||recoveringJump||mode!==null||(!allowPausedJump&&target!==null))
   return {ok:false,message:'Detén o finaliza el avance pendiente antes de aplicar una plantilla.'};
  if(unsaved)return {ok:false,message:'Guarda primero los cambios pendientes de la partida.'};
  if(storageCurrent()!==true){render();return {ok:false,message:'El guardado de la partida no está disponible o ha cambiado. Recarga antes de aplicar.'};}
  return null;
 }
 function routineApplicationError(code){
  const messages={ROUTINE_PREVIEW_STALE:'La hora o la rutina activa cambió desde la confirmación. Abre otra vez la plantilla.',
   INVALID_WEEK:'La plantilla contiene una semana no válida.',
   SLOT_ALREADY_SERVED:'El bloque actual ya se ha completado. Espera al siguiente bloque para aplicar esta plantilla.',
   ACTIVITY_BUSY:'Termina la actividad o el viaje actual antes de aplicar la plantilla.',
   ROUTINE_SCHEDULE_EXISTS:'Ya hay una rutina programada. Cancélala antes de programar otra o aplicar una plantilla ahora.',
   NO_ROUTINE_SCHEDULE:'Ya no hay una rutina programada.',
   INVALID_ROUTINE_SCHEDULE:'La programación de rutina no es válida.'};
  return {ok:false,message:messages[code]??labels[code]??('No se pudo aplicar la plantilla: '+code)};
 }
 function scheduleDate(minute){
  return 'lunes '+new Date(Date.UTC(2030,0,1)+minute*60000).toISOString().split('T')[0]+' a las 00:00 (hora del juego)';
 }
 function previewRoutineWeek(week,scheduledName){
  const blocked=applicationAvailability();if(blocked)return blocked;
  const scheduled=scheduledName!==undefined;
  const command={type:scheduled?'routine.scheduleWeek':'routine.applyWeek',...(scheduled?{name:scheduledName}:{}),week:week.map(day=>[...day]),expectedMinute:state.timeline.minute,
   expectedServedSlot:state.servedSlot,expectedWeek:state.week.map(day=>[...day])};
  const r=executeMinuteCommand(state,command);
  if(!r.ok)return routineApplicationError(r.code);
  let changed=0,obligations=0;
  const obligationsIds=new Set(['work','study','sleep']);
  for(let day=0;day<7;day++)for(let hour=0;hour<24;hour++){
   const before=state.week[day][hour],after=week[day][hour];
   if(before!==after){changed++;if(obligationsIds.has(before)||obligationsIds.has(after))obligations++;}
  }
  return {ok:true,command,changed,obligations,...(scheduled?{date:scheduleDate(r.state.routineSchedule.at)}:{})};
 }
 function commitRoutineWeek(command){
  const cancelling=command.type==='routine.cancelScheduledWeek',scheduling=command.type==='routine.scheduleWeek';
  const blocked=applicationAvailability({allowPausedJump:cancelling});if(blocked)return blocked;
  const r=executeMinuteCommand(state,command);
  if(!r.ok)return routineApplicationError(r.code);
  const raw=JSON.stringify(r.state);
  if(storageCurrent()!==true){render();return {ok:false,message:'El guardado cambió. No se confirmó el cambio de rutina.'};}
  try{storage.setItem(minuteSaveKey,raw);}
  catch{return {ok:false,retry:true,message:'No se pudo guardar la partida. La rutina activa y su programación no han cambiado; puedes reintentar o cancelar.'};}
  state=r.state;expectedStoredRaw=raw;unsaved=false;storageWarning='';
  routineScheduleNotice=cancelling?'Programación cancelada. La rutina activa no ha cambiado.':'';
  status=cancelling?'Programación cancelada y guardada.':scheduling?'Rutina programada y guardada.':'Rutina aplicada y guardada.';
  if(recoverableJump)rememberJump();
  syncEdit();render();
  return {ok:true};
 }
 function renderRoutineSchedule(){
  const note=$('routine-schedule-note'),cancel=$('routine-schedule-cancel');
  if(!note||!cancel)return;
  const q=state.routineSchedule;
  const due=q&&state.timeline.minute>=q.at;
  const text=q?'«'+q.name+'» · '+scheduleDate(q.at)+'. '+(due?'Pendiente: se aplicará cuando termine el bloqueo actual.':'La rutina actual sigue activa hasta el momento seguro de aplicación.')+(unsaved?' Hay cambios de partida sin guardar.':'')
   :routineScheduleNotice||'No hay una rutina programada.';
  if(note.textContent!==text)note.textContent=text;
  cancel.hidden=!q;cancel.disabled=!q||locked||recoveringJump||mode!==null||unsaved;
 }
 const cancelScheduleButton=$('routine-schedule-cancel');
 if(cancelScheduleButton)cancelScheduleButton.onclick=()=>{
  const blocked=applicationAvailability({allowPausedJump:true});
  if(blocked){$('template-status').textContent=blocked.message;$('template-status').focus();return;}
  const q=state.routineSchedule;if(!q)return;
  const command={type:'routine.cancelScheduledWeek',expectedAt:q.at,expectedCreatedAt:q.createdAt,expectedName:q.name,expectedWeek:q.week.map(day=>[...day])};
  if(!confirmRoutine('¿Cancelar la programación de «'+q.name+'»? No se modificará la rutina activa.'))return;
  const result=commitRoutineWeek(command);
  const note=$('routine-schedule-note'),message=$('template-status');
  message.textContent=result.ok?'Programación cancelada y partida guardada.':result.message;
  if(result.ok)note.focus();else message.focus();
 };
 mountMinuteTemplateLibrary({doc,storage,catalog:minuteDurations,activityLabel:id=>activities[id].label,getWeek:()=>state.week,
  canCapture:()=>!locked&&!recoveringJump&&mode===null&&storageCurrent()===true,
  previewApplication:previewRoutineWeek,commitApplication:commitRoutineWeek,
  previewSchedule:previewRoutineWeek,commitSchedule:commitRoutineWeek});
 $('edit').onclick=()=>manual({type:'routine.set',day:Number($('edit-day').value),hour:Number($('edit-hour').value),id:$('edit-action').value});
 $('copydays').onclick=()=>{if(confirmRoutine('¿Copiar este día a los cinco días laborables?')){manual({type:'routine.copyWorkdays',day:Number($('edit-day').value)});syncEdit();}};
 $('defaultdays').onclick=()=>{if(confirmRoutine('¿Restaurar la rutina semanal?')){manual({type:'routine.restore'});syncEdit();}};
 $('aid-enable').onclick=()=>manual({type:'foodBank.enable'},{clearTarget:true});
 $('aid-collect').onclick=()=>manual({type:'foodBank.collect'},{clearTarget:true});
 $('food-enable').onclick=()=>{const r=manual({type:'food.enable'},{clearTarget:true});if(r?.ok)syncFood();};
 $('food-save').onclick=()=>{try{const target=Number($('food-target').value),budgetCents=parseEuros($('food-budget').value);const r=manual({type:'food.configure',mode:$('food-mode').value,target,budgetCents});if(r?.ok)syncFood();}catch{status=labels.FOOD_CONFIG;render();}};
 $('food-rice').oninput=$('food-vegetables').oninput=renderBuy;
 $('food-buy').onclick=()=>manual({type:'activity.start',id:'domestic.buy',quantities:buyQuantities()},{clearTarget:true});
 $('food-store').onclick=()=>manual({type:'activity.start',id:'domestic.store'},{clearTarget:true});
 $('food-cook-quantity').oninput=renderCook;
 $('food-cook').onclick=()=>manual({type:'activity.start',id:'domestic.cook',quantity:Number($('food-cook-quantity').value)},{clearTarget:true});
 $('retry-save').onclick=()=>{
  if(!unsaved||locked||recoveringJump||mode!==null)return;
  if(save()&&!unsaved){status='Partida guardada localmente.';render();$('status').focus();return;}
  render();
  if(staleStorage)$('status').focus();
 };
 $('recovery-save').onclick=()=>{
  if(!unsaved||recoveringJump||mode!==null)return;
  try{
   const raw=JSON.stringify(state);loadMinuteGame(raw);
   const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
   const link=el('a');link.href=url;link.download='routinebound-recuperacion-minuto-'+state.timeline.minute+'.json';
   try{doc.body.append(link);link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
   status='Copia de esta pestaña preparada para descargar; la partida local sigue sin guardar.';
  }catch{status='No se ha podido descargar la copia. No recargues si quieres conservar estos cambios.';}
  render();$('status').focus();
 };
 $('reset').onclick=()=>{if(storageCurrent()===false){render();return;}if(!confirmReset())return;if(storageCurrent()===false){render();return;}stop();state=createMinuteGame({food:true,walking:true});routineScheduleNotice='';locked=false;recoveringJump=false;target=null;report=null;discardJump();status='Partida granular reiniciada.';save();syncEdit();syncFood();syncFuel();syncBus();$('talk-duration').value='5';$('talk-mode').value='exclusive';$('car-litres').value='10';$('travel-mode').value='walk';shell.reset();render();};
 if(!locked&&typeof expectedStoredRaw==='string'&&jumpStorage.canRestore(state.timeline.minute)){
  const raw=expectedStoredRaw;
  recoveringJump=true;status='Comprobando el salto guardado…';
  void jumpStorage.restore(raw,state.timeline.minute).then(savedTarget=>{
   if(disposed||!recoveringJump)return;
   recoveringJump=false;
   status='Listo para avanzar.';
   if(savedTarget!==null&&expectedStoredRaw===raw&&storageCurrent()===true){
    target=savedTarget;recoverableJump=true;status='Salto guardado. Reanuda cuando quieras.';
   }else discardJump();
   render();
  });
 }
 render();
 return {getState:()=>structuredClone(state),getTarget:()=>target,isRunning:()=>mode!==null,dispose:()=>{disposed=true;stop();}};
}

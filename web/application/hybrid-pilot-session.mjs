// Explicit browser pilot. No production save key, automatic handoff, or
// retry on failure. Only the hybrid owner can advance the committed clock.
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from './minute-engine.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from './hybrid-transition-lab.mjs';
import {activePopulationIds} from './minute-population.mjs';
import {isFoodBlock} from '../domain/minute-food-plan.mjs';
export const hybridPilotSaveKey='routinebound-hybrid-pilot-v1';
export const hybridPilotSizes=Object.freeze([4,10,25,50,100,250,500,1000]);
const options=Object.freeze({deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,cacheOwnedValidation:true});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const clone=structuredClone;
const allowed=new Set(['advance','routine.advance','activity.start','activity.cancel','secondary.start','secondary.cancel','encounter.start','encounter.cancel','event.resolve','initiative.configure','initiative.respond','routine.applyWeek','routine.scheduleWeek','routine.cancelScheduledWeek']);
export function hybridPilotStops(result){
 return !result.ok||!result.elapsed||!!result.detailWarning||['EVENT_PENDING','INVITATION_PENDING','CLOCK_HORIZON'].includes(result.code)||isFoodBlock(result.code);
}
export function createHybridPilotWorld(npcs){
 check(hybridPilotSizes.includes(npcs),'PILOT_INVALID_POPULATION');
 let s=createMinuteGame({profile:'full',food:true,walking:true,population:true});
 const run=command=>{const r=executeMinuteCommand(s,command);check(r.ok,r.code);s=r.state;};
 run({type:'neighborhood.enable'});
 if(npcs>=10)run({type:'neighborhood.generate'});
 if(npcs>=25){run({type:'neighborhood.expandDistrict'});run({type:'studentEmployment.enable'});}
 if(npcs>=50)run({type:'neighborhood.expandCity'});
 if(npcs>=100)run({type:'neighborhood.expandUrban'});
 if(npcs>100)run({type:'neighborhood.expandScale',target:npcs});
 run({type:'hydration.configure',enabled:true});
 run({type:'npcSocial.configure',enabled:true});
 check(activePopulationIds(s.population).length===npcs,'PILOT_INVALID_POPULATION');
 return s;
}
export function createHybridPilotSession({storage=null,now=()=>performance.now()}={}){
 let owner=null,npcs=null,observation=null,detail=null,dirty=false,replaceRequired=false,storageWarning='',detailWarning='',timings=null;
 let expectedStoredRaw,staleStorage=false,revision=0;
 function install(candidate,count){
  const nextDetail=candidate.reconcilePlayerDetail(),nextObservation=candidate.observe();
  owner=candidate;npcs=count;detail=nextDetail;observation=nextObservation;
  detailWarning='';timings=null;revision++;
 }
 // Corrupt/unsupported saves are never erased or silently replaced.
 try{
  check(storage,'PILOT_STORAGE_UNAVAILABLE');
  const raw=storage.getItem(hybridPilotSaveKey);expectedStoredRaw=raw;
  if(raw!==null){
   replaceRequired=true;
   const s=loadMinuteGame(raw),count=activePopulationIds(s.population).length;
   check(hybridPilotSizes.includes(count),'PILOT_INVALID_POPULATION');
   install(loadHybridPlayerTransactionLab(raw,options),count);
  }
 }catch(e){replaceRequired=true;storageWarning='No se pudo abrir el guardado experimental: '+(e.code??'PILOT_STORAGE_READ_FAILED')+'. Se conserva sin modificar.';}
 function view(){
  return clone({ready:owner!==null,npcs,observation,detail,dirty,replaceRequired,storageWarning,detailWarning,timings});
 }
 function start(count,{replace=false}={}){
  check(typeof replace==='boolean','PILOT_INVALID_CONFIRMATION');
  check(!(owner||replaceRequired)||replace,'PILOT_REPLACE_CONFIRMATION_REQUIRED');
  const world=createHybridPilotWorld(count),candidate=createHybridPlayerTransactionLab(world,options);
  install(candidate,count);dirty=true;replaceRequired=true;
  // Old bytes remain intact until the user explicitly saves the new world.
  return view();
 }
 function execute(command){
  check(owner,'PILOT_NOT_READY');check(!detailWarning,'PILOT_DETAIL_RECONCILIATION_REQUIRED');
  check(allowed.has(command?.type),'PILOT_COMMAND_UNSUPPORTED');
  if(['advance','routine.advance'].includes(command.type))
   check(Number.isSafeInteger(command.minutes)&&command.minutes>0&&command.minutes<=15,'PILOT_INVALID_STEP');
  const t=now(),result=owner.executeObserved(command),commandMs=now()-t;
  observation=result.observation;
  if(!result.ok){timings={commandMs,detailMs:0,totalMs:commandMs};return clone(result);}
  dirty=true;revision++;
  const d=now();
  // The command is already committed. A representation-policy error is
  // reported separately, never disguised as a failed command or retried.
  try{detail=owner.reconcilePlayerDetail();}
  catch(e){detailWarning='Avance confirmado. Error al reconciliar detalle: '+(e.code??'PILOT_DETAIL_ERROR');}
  const detailMs=now()-d;
  timings={commandMs,detailMs,totalMs:commandMs+detailMs};
  return clone({...result,...(detailWarning?{detailWarning}:{})});
 }
 // A preview is an explicit, read-only canonical authorization of a
 // detached checkpoint, never a tick, fallback, or change of ownership.
 const routineCommands=new Set(['routine.applyWeek','routine.scheduleWeek','routine.cancelScheduledWeek']);
 function previewRoutine(command){
  check(owner,'PILOT_NOT_READY');check(!detailWarning,'PILOT_DETAIL_RECONCILIATION_REQUIRED');
  check(routineCommands.has(command?.type),'PILOT_COMMAND_UNSUPPORTED');
  const r=executeMinuteCommand(owner.snapshot(),command);
  if(!r.ok)return {ok:false,code:r.code};
  return {ok:true,revision,command:clone(command),at:r.state.routineSchedule?.at};
 }
 function confirmRoutine(preview){
  check(preview?.ok===true&&routineCommands.has(preview.command?.type),'PILOT_COMMAND_UNSUPPORTED');
  if(preview.revision!==revision)return {ok:false,code:'ROUTINE_PREVIEW_STALE'};
  return execute(preview.command);
 }
 function save(){
  check(owner,'PILOT_NOT_READY');
  const t=now();
  try{
   check(storage,'PILOT_STORAGE_UNAVAILABLE');
   check(!staleStorage,'PILOT_STALE_STORAGE');
   check(expectedStoredRaw!==undefined,'PILOT_STORAGE_ORIGIN_UNKNOWN');
   const raw=owner.saveCanonical();
   // Only prevent overwriting a checkpoint already superseded by another
   // page. This is not an atomic lock for simultaneous localStorage writes.
   if(storage.getItem(hybridPilotSaveKey)!==expectedStoredRaw){
    staleStorage=true;check(false,'PILOT_STALE_STORAGE');
   }
   storage.setItem(hybridPilotSaveKey,raw);expectedStoredRaw=raw;
   dirty=false;replaceRequired=true;storageWarning='';
   return {ok:true,ms:now()-t,characters:raw.length};
  }catch(e){
   // DOMException.code is a legacy number; expose a stable domain code instead.
   const code=e.name==='QuotaExceededError'?'PILOT_STORAGE_QUOTA_EXCEEDED':
    typeof e.code==='string'?e.code:'PILOT_STORAGE_WRITE_FAILED';
   storageWarning=code==='PILOT_STALE_STORAGE'
    ? 'Otra pestaña cambió el guardado experimental. No se ha sobrescrito; recarga para abrir la partida actual.'
    : code==='PILOT_STORAGE_QUOTA_EXCEEDED'
     ? 'No se pudo guardar: no queda espacio de almacenamiento. El estado confirmado sigue en memoria.'
     : 'No se pudo guardar: '+code+'. El estado confirmado sigue en memoria.';
   return {ok:false,ms:now()-t,code};
  }
 }
 // The browser adapter must supply a same-origin exclusive lock manager. The
 // synchronous save remains the single-writer/local-test port; never use it as
 // a silent fallback after a failed or unavailable cross-context lock.
 let savePending=false;
 async function saveExclusive(lockManager){
  check(owner,'PILOT_NOT_READY');const t=now();
  const refused=(code,text)=>{storageWarning=text+' El estado confirmado sigue en memoria.';return {ok:false,ms:now()-t,code};};
  if(savePending)return refused('PILOT_SAVE_IN_PROGRESS','Hay otro guardado esperando.');
  if(typeof lockManager?.request!=='function')return refused('PILOT_SAVE_LOCK_UNAVAILABLE','No se puede garantizar el guardado exclusivo en este navegador.');
  const requestedRevision=revision;savePending=true;
  try{
   return await lockManager.request(hybridPilotSaveKey,()=>{
    if(requestedRevision!==revision)return refused('PILOT_SAVE_CHANGED_WHILE_WAITING','La partida cambió mientras esperaba el guardado; vuelve a guardar.');
    return save();
   });
  }catch{return refused('PILOT_SAVE_LOCK_FAILED','No se pudo obtener el bloqueo de guardado.');}
  finally{savePending=false;}
 }
 return Object.freeze({view,start,execute,save,saveExclusive,previewRoutine,confirmRoutine});
}

import {mountMinuteLab,minuteSaveKey} from './minute-lab.mjs';
import {recoveryIdFromSearch,recoveryStorage,validateRecovery} from './ui/minute-recovery.mjs';
import {createPausedJumpStorage} from './ui/paused-jump-storage.mjs';
const main=document.querySelector('main');
function blocked(message,storage){
 const p=document.createElement('p');p.setAttribute('role','alert');p.textContent=message;
 const retry=document.createElement('button');retry.type='button';retry.textContent='Volver a intentar';retry.onclick=()=>globalThis.location.reload();
 const a=document.createElement('a');a.href='minute-recovery.html';a.textContent='Volver a recuperación de partidas';
 main.replaceChildren(p,retry,a);
 // A blocked editor must still let the user take the last confirmed snapshot
 // to a compatible browser. Never expose a different slot or label invalid bytes as durable.
 const confirmed=()=>{const raw=storage?.getItem(minuteSaveKey);validateRecovery(raw);return raw;};
 try{
  confirmed();
  const download=document.createElement('button');download.type='button';
  download.textContent='Descargar último guardado confirmado';
  download.onclick=()=>{
   try{
    const raw=confirmed(),url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='routinebound-guardado-confirmado.json';
    try{document.body.append(link);link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
   }catch{p.textContent='El último guardado no se puede validar. No se ha modificado ningún dato.';}
  };
  main.append(download);
 }catch{/* No valid confirmed snapshot. Keep the original data untouched. */}
 main.inert=false;
}
function mount(id,storage){
 if(id===null)return mountMinuteLab();
 if(storage.getItem(minuteSaveKey)===null)throw Error('RECOVERY_MISSING');
 const note=document.getElementById('m-recovery-mode');
 note.hidden=false;note.textContent='Partida recuperada independiente · '+id.slice(0,8)+'. La partida habitual no se modifica.';
 return mountMinuteLab({storage,jumpStorage:createPausedJumpStorage({getStorage:()=>recoveryStorage(globalThis.sessionStorage,id)}),
  confirmReset:()=>globalThis.confirm('¿Reiniciar únicamente esta partida recuperada?')});
}
main.inert=true;
try{
 const id=recoveryIdFromSearch(globalThis.location.search),storage=id===null?globalThis.localStorage:recoveryStorage(globalThis.localStorage,id);
 if(id!==null&&storage.getItem(minuteSaveKey)===null)throw Error('RECOVERY_MISSING');
 // One writer for each slot, including time controls, schedules, reset, retry and templates.
 // A different recovery copy or the regular save never shares this lock.
 const locks=globalThis.navigator?.locks;
 if(!locks?.request)blocked('Este navegador no permite garantizar un único escritor por partida. No se ha modificado ningún guardado.',storage);
 else void locks.request('routinebound:minute-writer:v1:'+(id===null?'regular':id),{ifAvailable:true},async lock=>{
  if(!lock){blocked('Esta partida está abierta en otra pestaña. Ciérrala y vuelve a intentar. No se ha modificado ningún guardado.',storage);return;}
  const app=mount(id,storage);main.inert=false;
  // Hold for the document lifetime. The browser releases it when the context is destroyed.
  // Never release during an active timer or an unfinished save.
  await new Promise(resolve=>globalThis.addEventListener('pagehide',e=>{if(!e.persisted){app.dispose();resolve();}},{capture:true}));
 }).catch(()=>blocked('No se ha podido abrir la partida de forma segura. No se ha sobrescrito ningún guardado.',storage));
}catch{
 blocked('No se ha podido abrir la partida solicitada. No se ha sobrescrito ningún guardado.');
}

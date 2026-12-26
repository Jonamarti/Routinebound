import {mountMinuteLab,minuteSaveKey} from './minute-lab.mjs';
import {recoveryIdFromSearch,recoveryStorage} from './ui/minute-recovery.mjs';
import {createPausedJumpStorage} from './ui/paused-jump-storage.mjs';
try{
 const id=recoveryIdFromSearch(globalThis.location.search);
 if(id===null)mountMinuteLab();
 else{
  const storage=recoveryStorage(globalThis.localStorage,id);
  if(storage.getItem(minuteSaveKey)===null)throw Error('RECOVERY_MISSING');
  const note=document.getElementById('m-recovery-mode');
  note.hidden=false;note.textContent='Partida recuperada independiente · '+id.slice(0,8)+'. La partida habitual no se modifica.';
  mountMinuteLab({storage,jumpStorage:createPausedJumpStorage({getStorage:()=>recoveryStorage(globalThis.sessionStorage,id)}),
   confirmReset:()=>globalThis.confirm('¿Reiniciar únicamente esta partida recuperada?')});
 }
}catch(error){
 // Missing/invalid recovery routes never fall through to the regular game.
 // Keep the failure visible rather than starting an unrelated save.
 const p=document.createElement('p');p.setAttribute('role','alert');p.textContent='No se ha podido abrir la partida solicitada. No se ha sobrescrito ningún guardado.';
 const a=document.createElement('a');a.href='minute-recovery.html';a.textContent='Volver a recuperación de partidas';
 document.querySelector('main').replaceChildren(p,a);
}

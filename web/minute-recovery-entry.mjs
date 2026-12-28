import {validateRecovery,importRecovery,listRecoveries,recoveryMaxBytes,recoveryStorage} from './ui/minute-recovery.mjs';
import {minuteSaveKey} from './minute-lab.mjs';
import {formatEuros} from './domain/economy.mjs';
const file=document.getElementById('recovery-file'),preview=document.getElementById('recovery-preview'),status=document.getElementById('recovery-status'),button=document.getElementById('recovery-import'),list=document.getElementById('recovery-list');
let pending=null,version=0;
function link(id,label){const a=document.createElement('a');a.href='minute.html?recovery='+encodeURIComponent(id);a.textContent=label;return a;}
function refresh(){
 list.replaceChildren();
 try{
  for(const id of listRecoveries(localStorage)){
   const li=document.createElement('li');let label='Copia '+id.slice(0,8);
   try{const state=validateRecovery(recoveryStorage(localStorage,id).getItem(minuteSaveKey));label+=' · minuto '+state.timeline.minute+' · '+formatEuros(state.moneyCents)+' €';}catch{label+=' · no se ha podido validar';}
   li.append(link(id,label));list.append(li);
  }
  if(!list.children.length){const li=document.createElement('li');li.textContent='Todavía no hay copias recuperadas.';list.append(li);}
 }catch{status.textContent='No se ha podido leer el almacenamiento local.';}
}
file.addEventListener('change',async()=>{
 const token=++version;pending=null;button.disabled=true;preview.textContent='';status.textContent='';
 const selected=file.files?.[0];if(!selected)return;
 try{
  if(selected.size>recoveryMaxBytes)throw Error('RECOVERY_SIZE');
  const raw=await selected.text();if(token!==version)return;
  const state=validateRecovery(raw);pending=raw;
  preview.textContent='Copia válida: minuto '+state.timeline.minute+' · saldo '+formatEuros(state.moneyCents)+' €. Revisa estos datos antes de importar.';
  button.disabled=false;
 }catch{if(token===version)status.textContent='El archivo no es una partida granular compatible o es demasiado grande. No se ha modificado ningún guardado.';}
});
button.addEventListener('click',()=>{
 if(pending===null)return;
 button.disabled=true;
 try{
  const id=importRecovery(localStorage,pending);pending=null;file.value='';preview.textContent='';
  refresh();status.replaceChildren(document.createTextNode('Copia guardada. '),link(id,'Abrir partida recuperada'));
 }catch{button.disabled=false;status.textContent='No se ha podido guardar la copia. Conserva el archivo; no se ha reemplazado ningún guardado.';}
});
refresh();

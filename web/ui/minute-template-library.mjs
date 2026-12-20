import {createMinuteTemplateLibrary} from '../application/routine-templates.mjs';

export function mountMinuteTemplateLibrary({doc,storage,catalog,getWeek,canCapture}){
 const form=doc.getElementById('m-template-form');
 if(!form)return; // Existing embedding/test harnesses may omit the panel.
 const name=doc.getElementById('m-template-name'),list=doc.getElementById('m-template-list');
 const status=doc.getElementById('m-template-status');
 const library=createMinuteTemplateLibrary({storage,catalog});
 function render(){
  try{
   const {entries,unreadable}=library.list();
   list.replaceChildren(...entries.map(item=>{
    const row=doc.createElement('li');row.textContent=item.name;return row;
   }));
   return unreadable?' Algunas plantillas no se pudieron leer; se han conservado.':'';
  }catch{return ' No se ha podido leer el almacenamiento de plantillas.';}
 }
 status.textContent=render().trim();
 form.onsubmit=event=>{
  event.preventDefault();
  if(!canCapture()){
   status.textContent='La partida no está disponible para copiar su rutina.';
   return;
  }
  try{
   library.capture(name.value,getWeek());
   name.value='';
   status.textContent='Plantilla guardada.'+render();
  }catch(error){
   status.textContent=error?.message==='INVALID_TEMPLATE'?'Escribe un nombre de hasta 80 caracteres.':'No se ha podido guardar la plantilla. No se han cambiado la partida ni las copias anteriores.';
  }
 };
}

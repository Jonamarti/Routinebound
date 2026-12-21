import {createMinuteTemplateLibrary} from '../application/routine-templates.mjs';

export function mountMinuteTemplateLibrary({doc,storage,catalog,getWeek,canCapture}){
 const form=doc.getElementById('m-template-form');
 if(!form)return; // Existing embedding/test harnesses may omit the panel.
 const name=doc.getElementById('m-template-name'),list=doc.getElementById('m-template-list');
 const status=doc.getElementById('m-template-status');
 const library=createMinuteTemplateLibrary({storage,catalog});
 status.tabIndex=-1;
 function duplicate(item){
  const copyName='Copia de '+item.name.slice(0,71).replace(/[\uD800-\uDBFF]$/,'').trimEnd();
  try{
   const copy=library.duplicate(item,copyName);
   status.textContent='Copia creada.'+render(copy.id);
  }catch(error){
   status.textContent=error?.message==='TEMPLATE_SOURCE_CHANGED'
    ? 'La plantilla ha cambiado o ya no está disponible.'+render()
    : 'No se ha podido duplicar la plantilla. No se han cambiado la partida ni las copias anteriores.';
   status.focus();
  }
 }
 function render(focusId){
  try{
   const {entries,unreadable}=library.list();
   let selected;
   list.replaceChildren(...entries.map(item=>{
    const row=doc.createElement('li');
    const label=doc.createElement('span');label.textContent=item.name;
    const button=doc.createElement('button');button.type='button';
    button.textContent='Duplicar';button.setAttribute('aria-label','Duplicar «'+item.name+'»');
    button.onclick=()=>duplicate(item);
    row.append(label,' ',button);
    if(item.id===focusId){row.tabIndex=-1;selected=row;}
    return row;
   }));
   if(selected)selected.focus();
   else if(focusId)status.focus();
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

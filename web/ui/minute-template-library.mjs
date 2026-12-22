import {createMinuteTemplateLibrary,minuteTemplateJSONLimit} from '../application/routine-templates.mjs';
import {dayNames} from '../domain/routines.mjs';

export function mountMinuteTemplateLibrary({doc,storage,catalog,getWeek,canCapture,activityLabel=id=>id,previewApplication,commitApplication,previewSchedule,commitSchedule,templatePrefix}){
 const form=doc.getElementById('m-template-form');
 if(!form)return; // Existing embedding/test harnesses may omit the panel.
 const name=doc.getElementById('m-template-name'),list=doc.getElementById('m-template-list');
 const status=doc.getElementById('m-template-status');
 const library=createMinuteTemplateLibrary({storage,catalog,prefix:templatePrefix});
 const transfer=doc.getElementById('m-template-transfer');
 const importForm=doc.getElementById('m-template-import-form');
 const importText=doc.getElementById('m-template-import-text');
 const importFile=doc.getElementById('m-template-import-file');
 const readFile=doc.getElementById('m-template-read-file');
 const exportText=doc.getElementById('m-template-export-text');
 const download=doc.getElementById('m-template-download');
 const canTransfer=Boolean(transfer&&importForm&&importText&&importFile&&readFile&&exportText&&download);
 status.tabIndex=-1;
 let editorOpen=false;
 function canChangeList(){
  if(!editorOpen)return true;
  status.textContent='Guarda o cancela la edición abierta antes de cambiar otra plantilla.';
  return false;
 }
 function duplicate(item){
  if(!canChangeList())return;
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
 function openRename(row,item){
  if(!canChangeList())return;
  editorOpen=true;
  const editor=doc.createElement('form');
  const label=doc.createElement('label');label.textContent='Nuevo nombre';
  const input=doc.createElement('input');input.value=item.name;input.maxLength=80;input.required=true;
  label.append(' ',input);
  const save=doc.createElement('button');save.type='submit';save.textContent='Guardar nombre';
  const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
  editor.append(label,' ',save,' ',cancel);
  cancel.onclick=()=>{status.textContent='Renombrado cancelado.'+render(item.id);};
  editor.onsubmit=event=>{
   event.preventDefault();
   try{
    library.rename(item,input.value);
    status.textContent='Nombre guardado.'+render(item.id);
   }catch(error){
    if(error?.message==='TEMPLATE_SOURCE_CHANGED'){
     status.textContent='La plantilla ha cambiado o ya no está disponible.'+render();
     status.focus();
    }else{
     status.textContent=error?.message==='INVALID_TEMPLATE'
      ?'Escribe un nombre de hasta 80 caracteres.'
      :'No se ha podido guardar el nombre. No se han cambiado la partida ni las copias anteriores.';
     input.focus();
    }
   }
  };
  row.replaceChildren(editor);input.focus();
 }
 function openRemove(row,item){
  if(!canChangeList())return;
  editorOpen=true;
  const message=doc.createElement('p');
  message.textContent='¿Eliminar definitivamente la plantilla «'+item.name+'»? La rutina activa no cambiará.';
  const confirm=doc.createElement('button');confirm.type='button';confirm.textContent='Eliminar definitivamente';
  confirm.setAttribute('aria-label','Eliminar definitivamente «'+item.name+'»');
  const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
  cancel.onclick=()=>{status.textContent='Eliminación cancelada.'+render(item.id);};
  confirm.onclick=()=>{
   try{
    library.remove(item);
    status.textContent='Plantilla eliminada.'+render();
    status.focus();
   }catch(error){
    if(error?.message==='TEMPLATE_SOURCE_CHANGED'){
     status.textContent='La plantilla ha cambiado o ya no está disponible.'+render();
     status.focus();
    }else{
     status.textContent='No se ha podido eliminar la plantilla. No se han cambiado la partida ni las otras copias.';
     cancel.focus();
    }
   }
  };
  row.replaceChildren(message,confirm,' ',cancel);cancel.focus();
 }
 function openWeek(row,item){
  if(!canChangeList())return;
  editorOpen=true;
  const draft=item.week.map(day=>[...day]);
  const editor=doc.createElement('form');
  const heading=doc.createElement('p');heading.textContent='Editar bloques de «'+item.name+'». No cambia la rutina activa.';
  function field(text,options,initial){
   const label=doc.createElement('label');label.textContent=text;
   const select=doc.createElement('select');
   select.append(...options.map(([value,caption])=>{
    const option=doc.createElement('option');option.value=String(value);option.textContent=caption;return option;
   }));
   select.value=String(initial);label.append(' ',select);
   return {label,select};
  }
  const day=field('Día',dayNames.map((name,i)=>[i,name]),0);
  const hour=field('Hora',Array.from({length:24},(_,i)=>[i,String(i).padStart(2,'0')+':00']),0);
  const action=field('Actividad',Object.keys(catalog).map(id=>[id,activityLabel(id)]),draft[0][0]);
  const summary=doc.createElement('p');summary.setAttribute('role','status');
  const save=doc.createElement('button');save.type='submit';save.textContent='Guardar semana';
  const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
  const indices=()=>[Number(day.select.value),Number(hour.select.value)];
  function refresh(){
   const [d,h]=indices();
   action.select.value=draft[d][h];
   const changed=draft.reduce((n,slots,i)=>n+slots.filter((id,j)=>id!==item.week[i][j]).length,0);
   summary.textContent=changed===0?'Sin cambios pendientes.':changed+' de 168 bloques modificados. Los cambios aún no se han guardado.';
  }
  day.select.onchange=hour.select.onchange=refresh;
  action.select.onchange=()=>{
   const [d,h]=indices(),id=action.select.value;
   if(Object.hasOwn(catalog,id))draft[d][h]=id;
   refresh();
  };
  cancel.onclick=()=>{status.textContent='Edición cancelada.'+render(item.id);};
  editor.onsubmit=event=>{
   event.preventDefault();
   try{
    library.replaceWeek(item,draft);
    status.textContent='Semana guardada.'+render(item.id);
   }catch(error){
    if(error?.message==='TEMPLATE_SOURCE_CHANGED'){
     status.textContent='La plantilla ha cambiado o ya no está disponible.'+render();
     status.focus();
    }else{
     status.textContent=error?.message==='INVALID_TEMPLATE'
      ?'La semana contiene bloques no válidos.'
      :'No se ha podido guardar la semana. No se han cambiado la partida ni las otras copias.';
     action.select.focus();
    }
   }
  };
  editor.append(heading,day.label,' ',hour.label,' ',action.label,summary,save,' ',cancel);
  row.replaceChildren(editor);refresh();day.select.focus();
 }
 function openApply(row,item,scheduled=false){
  if(!canChangeList())return;
  let preview;
  try{
   const week=library.weekForApplication(item);
   preview=scheduled?previewSchedule(week,item.name):previewApplication(week);
  }
  catch(error){
   status.textContent=error?.message==='TEMPLATE_SOURCE_CHANGED'
    ?'La plantilla ha cambiado o ya no está disponible.'+render()
    :'No se ha podido leer la plantilla.';
   status.focus();return;
  }
  if(!preview.ok){status.textContent=preview.message;status.focus();return;}
  if(!scheduled&&preview.changed===0){status.textContent='La rutina activa ya coincide con esta plantilla.';status.focus();return;}
  editorOpen=true;
  const message=doc.createElement('p');
  const changes='Cambiarán '+preview.changed+' de 168 bloques recurrentes; '+preview.obligations+' afectan a trabajo, estudio o sueño.';
  message.textContent=scheduled
   ?'¿Programar «'+item.name+'» para '+preview.date+'? '+changes+' Si hay una actividad, viaje o decisión pendiente, esperará hasta que sea seguro. Se guardará una copia independiente; ediciones posteriores de esta plantilla no alterarán lo programado.'
   :'¿Aplicar «'+item.name+'» ahora? '+changes+' El tiempo ya transcurrido no cambia: los bloques pasados solo se ejecutarán cuando vuelvan a llegar.';
  const confirm=doc.createElement('button');confirm.type='button';confirm.textContent=scheduled?'Confirmar programación':'Confirmar aplicación';
  confirm.setAttribute('aria-label',confirm.textContent+' de «'+item.name+'»');
  const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
  cancel.onclick=()=>{status.textContent=(scheduled?'Programación cancelada.':'Aplicación cancelada.')+render(item.id);};
  confirm.onclick=()=>{
   try{library.weekForApplication(item);}
   catch(error){
    status.textContent=error?.message==='TEMPLATE_SOURCE_CHANGED'
     ?'La plantilla ha cambiado o ya no está disponible.'+render()
     :'No se ha podido leer la plantilla.';
    status.focus();return;
   }
   const result=scheduled?commitSchedule(preview.command):commitApplication(preview.command);
   if(result.ok){status.textContent=(result.message??(scheduled?'Rutina programada y partida guardada.':'Rutina aplicada y partida guardada.'))+render(item.id);return;}
   if(result.retry){status.textContent=result.message;cancel.focus();return;}
   status.textContent=result.message+render(item.id);status.focus();
  };
  row.replaceChildren(message,confirm,' ',cancel);cancel.focus();
 }
 function exportCopy(item){
  if(!canChangeList())return;
  try{
   const json=library.exportJSON(item);
   exportText.value=json;
   download.href='data:application/json;charset=utf-8,'+encodeURIComponent(json);
   download.download='routinebound-rutina.json';download.hidden=false;
   transfer.open=true;exportText.focus();
   status.textContent='JSON preparado para copiar o descargar. No incluye datos de la partida.';
  }catch(error){
   status.textContent=error?.message==='TEMPLATE_SOURCE_CHANGED'
    ?'La plantilla ha cambiado o ya no está disponible.'+render()
    :'No se ha podido exportar la plantilla.';
   status.focus();
  }
 }
 if(canTransfer){
  let readEpoch=0;
  importText.maxLength=minuteTemplateJSONLimit;
  importText.oninput=importFile.onchange=()=>{readEpoch++;};
  readFile.onclick=async()=>{
   const epoch=++readEpoch,file=importFile.files?.[0],previous=importText.value;
   if(!file){status.textContent='Elige un archivo JSON primero.';return;}
   if(file.size>minuteTemplateJSONLimit*3){
    status.textContent='El archivo supera el límite de tamaño.';return;
   }
   try{
    const raw=await file.text();
    if(epoch!==readEpoch||importText.value!==previous)return;
    if(typeof raw!=='string'||raw.length>minuteTemplateJSONLimit){
     status.textContent='El archivo supera el límite de tamaño.';return;
    }
    importText.value=raw;importText.focus();
    status.textContent='Archivo leído. Revisa el contenido e importa explícitamente como copia.';
   }catch{
    if(epoch===readEpoch)status.textContent='No se ha podido leer el archivo.';
   }
  };
  importForm.onsubmit=event=>{
   event.preventDefault();
   if(!canChangeList())return;
   readEpoch++;
   try{
    const copy=library.importJSON(importText.value);
    importText.value='';importFile.value='';
    status.textContent='Plantilla importada como copia nueva.'+render(copy.id);
   }catch(error){
    status.textContent=error?.message==='UNSUPPORTED_TEMPLATE_VERSION'
     ?'Versión de plantilla no compatible. El JSON se ha conservado.'
     :error?.message==='INVALID_TEMPLATE_JSON'
      ?'JSON de plantilla no válido o demasiado grande. Revisa el formato y los bloques.'
      :'No se ha podido importar. El JSON y las copias anteriores se han conservado.';
    importText.focus();
   }
  };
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
    const rename=doc.createElement('button');rename.type='button';
    rename.textContent='Renombrar';rename.setAttribute('aria-label','Renombrar «'+item.name+'»');
    rename.onclick=()=>openRename(row,item);
    const remove=doc.createElement('button');remove.type='button';remove.textContent='Eliminar';
    remove.setAttribute('aria-label','Eliminar «'+item.name+'»');
    remove.onclick=()=>openRemove(row,item);
    const edit=doc.createElement('button');edit.type='button';edit.textContent='Editar semana';
    edit.setAttribute('aria-label','Editar semana de «'+item.name+'»');
    edit.onclick=()=>openWeek(row,item);
    row.append(label,' ',button,' ',rename,' ',edit,' ',remove);
    if(typeof previewApplication==='function'&&typeof commitApplication==='function'){
     const applyButton=doc.createElement('button');applyButton.type='button';applyButton.textContent='Aplicar ahora';
     applyButton.setAttribute('aria-label','Aplicar ahora «'+item.name+'»');
     applyButton.onclick=()=>openApply(row,item);
     row.append(' ',applyButton);
    }
    if(typeof previewSchedule==='function'&&typeof commitSchedule==='function'){
     const scheduleButton=doc.createElement('button');scheduleButton.type='button';scheduleButton.textContent='Programar próximo lunes';
     scheduleButton.setAttribute('aria-label','Programar próximo lunes «'+item.name+'»');
     scheduleButton.onclick=()=>openApply(row,item,true);
     row.append(' ',scheduleButton);
    }
    if(canTransfer){
     const exportButton=doc.createElement('button');exportButton.type='button';exportButton.textContent='Exportar JSON';
     exportButton.setAttribute('aria-label','Exportar JSON de «'+item.name+'»');
     exportButton.onclick=()=>exportCopy(item);
     row.append(' ',exportButton);
    }
    if(item.id===focusId){row.tabIndex=-1;selected=row;}
    return row;
   }));
   editorOpen=false;
   if(selected)selected.focus();
   else if(focusId)status.focus();
   return unreadable?' Algunas plantillas no se pudieron leer; se han conservado.':'';
  }catch{return ' No se ha podido leer el almacenamiento de plantillas.';}
 }
 status.textContent=render().trim();
 form.onsubmit=event=>{
  event.preventDefault();
  if(!canChangeList())return;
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

import {createMinuteTemplateLibrary,minuteTemplateJSONLimit,routineTemplateDescriptionLimit,routineTemplateGoalLimit,routineTemplateMaxGoals} from '../application/routine-templates.mjs';
import {dayNames} from '../domain/routines.mjs';

export function mountMinuteTemplateLibrary({doc,storage,catalog,getWeek,canCapture,activityLabel=id=>id,previewApplication,commitApplication,previewSchedule,commitSchedule,templatePrefix,withTemplateMutation}){
 const form=doc.getElementById('m-template-form');
 if(!form)return; // Existing embedding/test harnesses may omit the panel.
 const name=doc.getElementById('m-template-name'),list=doc.getElementById('m-template-list');
 const status=doc.getElementById('m-template-status');
 const captureDescription=doc.getElementById('m-template-description'),captureGoals=doc.getElementById('m-template-goals');
 function metadataFrom(description,goals){
  return {description:description?.value??'',goals:(goals?.value??'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean)};
 }
 const invalidMetadata='Usa una descripción de hasta '+routineTemplateDescriptionLimit+' caracteres y hasta '+routineTemplateMaxGoals+' objetivos de '+routineTemplateGoalLimit+' caracteres, uno por línea.';
 if(captureDescription)captureDescription.maxLength=routineTemplateDescriptionLimit;
 if(captureGoals)captureGoals.maxLength=routineTemplateMaxGoals*(routineTemplateGoalLimit+1);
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
 let editorOpen=false,mutationPending=false;
 function runMutation(operation,success,failure){
  if(mutationPending)return;
  if(!withTemplateMutation){
   try{success(operation());}catch(error){failure(error);}
   return;
  }
  mutationPending=true;
  const controls=[form,list,importForm].filter(Boolean).flatMap(root=>Array.from(root.querySelectorAll('button,input,textarea,select')));
  const previous=controls.map(control=>control.disabled);
  for(const control of controls)control.disabled=true;
  status.textContent='Esperando disponibilidad de la biblioteca…';
  function finish(){mutationPending=false;controls.forEach((control,i)=>{control.disabled=previous[i];});}
  return Promise.resolve().then(()=>withTemplateMutation(operation)).then(value=>{
   finish();success(value);
  },error=>{
   finish();failure(error);
  });
 }
 function mutationError(error,fallback){
  return error?.message==='TEMPLATE_LOCK_UNAVAILABLE'
   ?'No se puede garantizar la edición entre pestañas en este navegador. La plantilla anterior se ha conservado.'
   :fallback;
 }
 function canChangeList(){
  if(mutationPending)return false;
  if(!editorOpen)return true;
  status.textContent='Guarda o cancela la edición abierta antes de cambiar otra plantilla.';
  return false;
 }
 function duplicate(item){
  if(!canChangeList())return;
  const copyName='Copia de '+item.name.slice(0,71).replace(/[\uD800-\uDBFF]$/,'').trimEnd();
  return runMutation(()=>library.duplicate(item,copyName),copy=>{
   status.textContent='Copia creada.'+render(copy.id);
  },error=>{
   status.textContent=error?.message==='TEMPLATE_SOURCE_CHANGED'
    ? 'La plantilla ha cambiado o ya no está disponible.'+render()
    : mutationError(error,'No se ha podido duplicar la plantilla. No se han cambiado la partida ni las copias anteriores.');
   status.focus();
  });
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
  cancel.onclick=()=>{if(mutationPending)return;status.textContent='Renombrado cancelado.'+render(item.id);};
  editor.onsubmit=event=>{
   event.preventDefault();
   const submitted=input.value;
   return runMutation(()=>library.rename(item,submitted),()=>{
    status.textContent='Nombre guardado.'+render(item.id);
   },error=>{
    if(error?.message==='TEMPLATE_SOURCE_CHANGED'){
     status.textContent='La plantilla ha cambiado o ya no está disponible.'+render();
     status.focus();
    }else{
     status.textContent=error?.message==='INVALID_TEMPLATE'
      ?'Escribe un nombre de hasta 80 caracteres.'
      :mutationError(error,'No se ha podido guardar el nombre. No se han cambiado la partida ni las copias anteriores.');
     input.focus();
    }
   });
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
  cancel.onclick=()=>{if(mutationPending)return;status.textContent='Eliminación cancelada.'+render(item.id);};
  confirm.onclick=()=>{
   return runMutation(()=>library.remove(item),()=>{
    status.textContent='Plantilla eliminada.'+render();
    status.focus();
   },error=>{
    if(error?.message==='TEMPLATE_SOURCE_CHANGED'){
     status.textContent='La plantilla ha cambiado o ya no está disponible.'+render();
     status.focus();
    }else{
     status.textContent=mutationError(error,'No se ha podido eliminar la plantilla. No se han cambiado la partida ni las otras copias.');
     cancel.focus();
    }
   });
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
  cancel.onclick=()=>{if(mutationPending)return;status.textContent='Edición cancelada.'+render(item.id);};
  editor.onsubmit=event=>{
   event.preventDefault();
   const submitted=draft.map(day=>[...day]);
   return runMutation(()=>library.replaceWeek(item,submitted),()=>{
    status.textContent='Semana guardada.'+render(item.id);
   },error=>{
    if(error?.message==='TEMPLATE_SOURCE_CHANGED'){
     status.textContent='La plantilla ha cambiado o ya no está disponible.'+render();
     status.focus();
    }else{
     status.textContent=error?.message==='INVALID_TEMPLATE'
      ?'La semana contiene bloques no válidos.'
      :mutationError(error,'No se ha podido guardar la semana. No se han cambiado la partida ni las otras copias.');
     action.select.focus();
    }
   });
  };
  editor.append(heading,day.label,' ',hour.label,' ',action.label,summary,save,' ',cancel);
  row.replaceChildren(editor);refresh();day.select.focus();
 }
 function openMetadata(row,item){
  if(!canChangeList())return;
  editorOpen=true;
  const editor=doc.createElement('form');
  const heading=doc.createElement('p');
  heading.textContent=item.version===1?'Guardar los detalles actualizará esta plantilla al formato 2, sin cambiar su ID ni semana.':'Editar detalles de «'+item.name+'».';
  const descriptionLabel=doc.createElement('label');descriptionLabel.textContent='Descripción (opcional)';
  const description=doc.createElement('textarea');description.rows=3;description.maxLength=routineTemplateDescriptionLimit;description.value=item.description??'';
  descriptionLabel.append(' ',description);
  const goalsLabel=doc.createElement('label');goalsLabel.textContent='Objetivos (opcionales, uno por línea)';
  const goals=doc.createElement('textarea');goals.rows=4;goals.maxLength=routineTemplateMaxGoals*(routineTemplateGoalLimit+1);goals.value=(item.goals??[]).join('\n');
  goalsLabel.append(' ',goals);
  const hint=doc.createElement('p');hint.textContent=invalidMetadata+' Son notas de planificación; no se ejecutan automáticamente.';
  const save=doc.createElement('button');save.type='submit';save.textContent='Guardar detalles';
  const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancelar';
  cancel.onclick=()=>{if(mutationPending)return;status.textContent='Edición de detalles cancelada.'+render(item.id);};
  editor.onsubmit=event=>{
   event.preventDefault();
   const submitted=metadataFrom(description,goals);
   return runMutation(()=>library.replaceMetadata(item,submitted),()=>{
    status.textContent=(item.version===1?'Plantilla actualizada al formato 2.':'Detalles guardados.')+render(item.id);
   },error=>{
    if(error?.message==='TEMPLATE_SOURCE_CHANGED'){
     status.textContent='La plantilla ha cambiado o ya no está disponible.'+render();status.focus();
    }else{
     status.textContent=error?.message==='INVALID_TEMPLATE_METADATA'?invalidMetadata:mutationError(error,'No se han podido guardar los detalles. La plantilla anterior se ha conservado.');
     description.focus();
    }
   });
  };
  editor.append(heading,descriptionLabel,goalsLabel,hint,save,' ',cancel);
  row.replaceChildren(editor);description.focus();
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
   const submitted=importText.value;
   return runMutation(()=>library.importJSON(submitted),copy=>{
    importText.value='';importFile.value='';
    status.textContent='Plantilla importada como copia nueva.'+render(copy.id);
   },error=>{
    status.textContent=error?.message==='UNSUPPORTED_TEMPLATE_VERSION'
     ?'Versión de plantilla no compatible. El JSON se ha conservado.'
     :error?.message==='INVALID_TEMPLATE_JSON'
      ?'JSON de plantilla no válido o demasiado grande. Revisa el formato y los bloques.'
      :mutationError(error,'No se ha podido importar. El JSON y las copias anteriores se han conservado.');
    importText.focus();
   });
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
    const metadata=doc.createElement('button');metadata.type='button';metadata.textContent='Editar detalles';
    metadata.setAttribute('aria-label','Editar detalles de «'+item.name+'»');
    metadata.onclick=()=>openMetadata(row,item);
    row.append(label,' ',button,' ',rename,' ',edit,' ',metadata,' ',remove);
    if(item.version===1){
     const legacy=doc.createElement('p');legacy.textContent='Formato anterior: actualízalo al guardar los detalles.';row.append(legacy);
    }else{
     if(item.description){const description=doc.createElement('p');description.textContent=item.description;row.append(description);}
     if(item.goals.length){
      const heading=doc.createElement('p');heading.textContent='Objetivos';
      const goals=doc.createElement('ul');
      for(const text of item.goals){const goal=doc.createElement('li');goal.textContent=text;goals.append(goal);}
      row.append(heading,goals);
     }
    }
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
  function failure(error){
   status.textContent=error?.message==='INVALID_TEMPLATE_METADATA'?invalidMetadata:error?.message==='INVALID_TEMPLATE'?'Escribe un nombre de hasta 80 caracteres.':mutationError(error,'No se ha podido guardar la plantilla. No se han cambiado la partida ni las copias anteriores.');
  }
  const submittedName=name.value,submittedMetadata=metadataFrom(captureDescription,captureGoals);
  let submittedWeek;
  try{submittedWeek=withTemplateMutation?structuredClone(getWeek()):getWeek();}catch(error){failure(error);return;}
  return runMutation(()=>library.capture(submittedName,submittedWeek,submittedMetadata),()=>{
   name.value='';if(captureDescription)captureDescription.value='';if(captureGoals)captureGoals.value='';
   status.textContent='Plantilla guardada.'+render();
  },failure);
 };
}

import {createMinuteTemplateLibrary} from '../application/routine-templates.mjs';
import {dayNames} from '../domain/routines.mjs';

export function mountMinuteTemplateLibrary({doc,storage,catalog,getWeek,canCapture,activityLabel=id=>id}){
 const form=doc.getElementById('m-template-form');
 if(!form)return; // Existing embedding/test harnesses may omit the panel.
 const name=doc.getElementById('m-template-name'),list=doc.getElementById('m-template-list');
 const status=doc.getElementById('m-template-status');
 const library=createMinuteTemplateLibrary({storage,catalog});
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

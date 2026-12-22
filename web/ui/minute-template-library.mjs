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
 function openRename(row,item){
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
    row.append(label,' ',button,' ',rename,' ',remove);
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

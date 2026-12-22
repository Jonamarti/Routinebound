import {validDenseWeek} from '../domain/routines.mjs';

export const minuteTemplatePrefix='routinebound-minute-templates-v1:';
export const hybridPilotTemplatePrefix='routinebound-hybrid-pilot-templates-v1:';
export const hourlyTemplatePrefix='routinebound-hourly-templates-v1:';
export const hourlyDebugTemplatePrefix='routinebound-hourly-debug-templates-v1:';
export const minuteTemplateJSONLimit=8192;
const transferFormat='routinebound-minute-template';
const transferFields=['format','name','version','week'];
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id);
const validName=name=>typeof name==='string'&&name.length>0&&name.length<=80&&name===name.trim();
const exactFields=['id','name','version','week'];

// One storage key per copy keeps independent creates from overwriting one
// another. This is not a general compare-and-swap or a template editor.
export function createMinuteTemplateLibrary({storage,catalog,newId=()=>globalThis.crypto.randomUUID(),prefix=minuteTemplatePrefix}){
 if(![minuteTemplatePrefix,hybridPilotTemplatePrefix,hourlyTemplatePrefix,hourlyDebugTemplatePrefix].includes(prefix))throw Error('INVALID_TEMPLATE_NAMESPACE');
 const key=id=>prefix+id;
 function isTemplate(entry,id){
  return !!entry&&typeof entry==='object'&&Object.keys(entry).sort().join(',')===exactFields.join(',')&&
   entry.id===id&&validId(id)&&entry.version===1&&validName(entry.name)&&validDenseWeek(entry.week,catalog);
 }
 function list(){
  const entries=[];let unreadable=0;
  const keys=[];
  for(let i=0,length=storage.length;i<length;i++){
   const k=storage.key(i);if(k?.startsWith(prefix))keys.push(k);
  }
  for(const k of new Set(keys)){
   const raw=storage.getItem(k);
   if(raw===null)continue; // An entry may have disappeared in another tab.
   try{
    const entry=JSON.parse(raw);
    if(isTemplate(entry,k.slice(prefix.length)))entries.push(entry);else unreadable++;
   }catch{unreadable++;}
  }
  entries.sort((a,b)=>a.name.localeCompare(b.name,'es')||a.id.localeCompare(b.id,'en'));
  return {entries,unreadable};
 }
 function capture(rawName,week){
  const name=typeof rawName==='string'?rawName.trim():null;
  if(!validName(name)||!validDenseWeek(week,catalog))throw Error('INVALID_TEMPLATE');
  const id=newId();
  if(!validId(id)||storage.getItem(key(id))!==null)throw Error('TEMPLATE_ID_CONFLICT');
  const entry={version:1,id,name,week:week.map(day=>[...day])};
  storage.setItem(key(id),JSON.stringify(entry));
  return entry;
 }
 // Require the selected snapshot to match. This check is not atomic across tabs.
 function readSelected(selected){
  if(!isTemplate(selected,selected?.id))throw Error('INVALID_TEMPLATE');
  const raw=storage.getItem(key(selected.id));
  let current;
  try{current=JSON.parse(raw);}catch{throw Error('TEMPLATE_SOURCE_CHANGED');}
  if(!isTemplate(current,selected.id)||JSON.stringify(current)!==JSON.stringify(selected))
   throw Error('TEMPLATE_SOURCE_CHANGED');
  return current;
 }
 // Duplicate never writes to the selected source.
 function duplicate(selected,name){
  return capture(name,readSelected(selected).week);
 }
 // Rename is explicit, preserves the ID and week, and only writes this key.
 function rename(selected,rawName){
  const name=typeof rawName==='string'?rawName.trim():null;
  if(!validName(name))throw Error('INVALID_TEMPLATE');
  const current=readSelected(selected);
  if(name===current.name)return current;
  const entry={...current,name};
  storage.setItem(key(current.id),JSON.stringify(entry));
  return entry;
 }
 // Explicit deletion targets only the selected, still-readable template.
 function remove(selected){
  const current=readSelected(selected);
  storage.removeItem(key(current.id));
 }
 // Replace only the named template's week, never the active game.
 function replaceWeek(selected,week){
  if(!validDenseWeek(week,catalog))throw Error('INVALID_TEMPLATE');
  const current=readSelected(selected);
  if(current.week.every((day,d)=>day.every((id,h)=>id===week[d][h])))return current;
  const entry={...current,week:week.map(day=>[...day])};
  storage.setItem(key(current.id),JSON.stringify(entry));
  return entry;
 }
 // Portable copies never include a storage ID, save state or NPC data.
 function exportJSON(selected){
  const current=readSelected(selected);
  return JSON.stringify({format:transferFormat,version:1,name:current.name,week:current.week},null,2);
 }
 function importJSON(raw){
  if(typeof raw!=='string'||raw.length>minuteTemplateJSONLimit)throw Error('INVALID_TEMPLATE_JSON');
  let entry;
  try{entry=JSON.parse(raw.trim());}catch{throw Error('INVALID_TEMPLATE_JSON');}
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||entry.format!==transferFormat)throw Error('INVALID_TEMPLATE_JSON');
  if(entry.version!==1)throw Error('UNSUPPORTED_TEMPLATE_VERSION');
  if(Object.keys(entry).sort().join(',')!==transferFields.join(',')||
     !validName(entry.name)||!validDenseWeek(entry.week,catalog))throw Error('INVALID_TEMPLATE_JSON');
  // Always allocate a new local ID. An import can never replace an existing key.
  return capture(entry.name,entry.week);
 }
 // Read only a still-current template, and detach its week for confirmation.
 function weekForApplication(selected){
  return readSelected(selected).week.map(day=>[...day]);
 }
 return {list,capture,duplicate,rename,remove,replaceWeek,exportJSON,importJSON,weekForApplication};
}

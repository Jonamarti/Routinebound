import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultWeek} from '../web/domain/routines.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix,hybridPilotTemplatePrefix,hourlyTemplatePrefix,hourlyDebugTemplatePrefix,minuteTemplateJSONLimit} from '../web/application/routine-templates.mjs';
import {mountMinuteTemplateLibrary} from '../web/ui/minute-template-library.mjs';

const week=defaultWeek(),catalog=Object.fromEntries(week.flat().map(id=>[id,{}]));
const prefixes=[minuteTemplatePrefix,hybridPilotTemplatePrefix,hourlyTemplatePrefix,hourlyDebugTemplatePrefix];
const legacy={version:1,id:'old',name:'A original',week};
const details={description:'Semana de recuperación',goals:['Dormir más','Estudiar programación']};
function setup(prefix=minuteTemplatePrefix){
 const key=prefix+legacy.id,data=new Map(prefixes.map(p=>[p+legacy.id,JSON.stringify(legacy)]));
 data.set(prefix+'future','{"version":99}');
 data.set('routinebound-v1','hourly game');data.set('routinebound-debug-v1','debug game');
 data.set('routinebound-minute-lab-v2','minute game');data.set('routinebound-hybrid-pilot-v1','pilot game');
 let fail=false,writes=0,serial=0;
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,
  setItem(k,v){if(fail)throw new DOMException('fake','QuotaExceededError');writes++;data.set(k,v)},removeItem:k=>data.delete(k)};
 const lib=(id)=>createMinuteTemplateLibrary({storage,catalog,prefix,newId:()=>id??'new'+(++serial)});
 return {key,prefix,data,storage,lib,library:lib(),writes:()=>writes,fail:value=>{fail=value}};
}
test('legacy records are readable without writes and explicit migration preserves ID and all unrelated bytes in four modes',()=>{
 for(const prefix of prefixes){
  const s=setup(prefix),before=new Map(s.data),library=s.library;
  assert.deepEqual(library.list(),{entries:[legacy],unreadable:1});
  assert.deepEqual(library.weekForApplication(legacy),week);
  const oldExport=JSON.parse(library.exportJSON(legacy));
  assert.deepEqual(oldExport,{format:'routinebound-minute-template',version:1,name:legacy.name,week});
  assert.deepEqual(s.data,before);assert.equal(s.writes(),0);
  const migrated=library.replaceMetadata(legacy,details);
  assert.deepEqual(migrated,{...legacy,version:2,...details});
  assert.deepEqual(library.list().entries,[migrated]);assert.equal(s.writes(),1);
  before.set(s.key,JSON.stringify(migrated));assert.deepEqual(s.data,before);
  assert.deepEqual(library.replaceMetadata(migrated,details),migrated);assert.equal(s.writes(),1);
  assert.throws(()=>library.replaceMetadata(legacy,details),{message:'TEMPLATE_SOURCE_CHANGED'});
  assert.deepEqual(s.data,before);
 }
});
test('explicit empty metadata migrates v1; legacy rename or week editing does not migrate implicitly',()=>{
 const s=setup(),library=s.library;
 const named=library.rename(legacy,'Otra');assert.equal(named.version,1);
 const draft=structuredClone(week);draft[0][0]='rest';
 const edited=library.replaceWeek(named,draft);assert.equal(edited.version,1);
 const migrated=library.replaceMetadata(edited,{description:'',goals:[]});
 assert.deepEqual(migrated,{...edited,version:2,description:'',goals:[]});
 assert.equal(s.writes(),3);
});
test('new captures, duplicate, rename, week edits and JSON transfers preserve detached metadata',()=>{
 const s=setup(),library=s.library;
 const entered=structuredClone(details),captured=library.capture(' B nueva ',week,entered);
 assert.equal(captured.version,2);assert.equal(captured.name,'B nueva');
 entered.goals[0]='changed caller';captured.goals[0]='changed returned';
 const current=library.list().entries.find(e=>e.id===captured.id);
 assert.deepEqual(current.goals,details.goals);assert.equal(current.description,details.description);
 const copy=library.duplicate(current,'Copia');
 assert.equal(copy.version,2);assert.notEqual(copy.id,current.id);assert.deepEqual(copy.goals,details.goals);
 assert.notEqual(copy.goals,current.goals);
 const renamed=library.rename(copy,'Renombrada');
 const draft=structuredClone(week);draft[0][0]='rest';
 const edited=library.replaceWeek(renamed,draft);
 assert.deepEqual(edited.goals,details.goals);assert.equal(edited.description,details.description);
 const raw=library.exportJSON(edited);
 assert.deepEqual(JSON.parse(raw),{format:'routinebound-minute-template',version:2,name:edited.name,week:draft,...details});
 assert(raw.length<=minuteTemplateJSONLimit);
 const imported=library.importJSON(raw);assert.notEqual(imported.id,edited.id);
 assert.deepEqual(imported,{...edited,id:imported.id});
 const importedLegacy=library.importJSON(library.exportJSON(legacy));
 assert.equal(importedLegacy.version,2);assert.equal(importedLegacy.description,'');assert.deepEqual(importedLegacy.goals,[]);
 assert.equal(s.data.get(s.key),JSON.stringify(legacy));
});
test('invalid metadata, corrupt or future records, stale snapshots and quota cannot overwrite a record',()=>{
 const s=setup(),library=s.library,before=new Map(s.data),sparse=Array(1);
 const invalid=[null,{},[],{...details,description:42},{...details,description:'x'.repeat(501)},
  {...details,goals:['x'.repeat(121)]},{...details,goals:Array(7).fill('x')},{...details,goals:['  ']},
  {...details,goals:[null]},{...details,goals:['x\ny']},{...details,goals:sparse},{...details,extra:true}];
 for(const value of invalid){
  assert.throws(()=>library.replaceMetadata(legacy,value),{message:'INVALID_TEMPLATE_METADATA'});
  assert.throws(()=>library.capture('Invalid',week,value),{message:'INVALID_TEMPLATE_METADATA'});
 }
 assert.deepEqual(s.data,before);assert.equal(s.writes(),0);
 s.fail(true);assert.throws(()=>library.replaceMetadata(legacy,details),{name:'QuotaExceededError'});
 assert.deepEqual(s.data,before);s.fail(false);
 for(const replacement of [null,'{','{"version":99}',JSON.stringify({...legacy,name:'Changed'})]){
  if(replacement===null)s.data.delete(s.key);else s.data.set(s.key,replacement);
  const current=new Map(s.data);
  assert.throws(()=>library.replaceMetadata(legacy,details),{message:'TEMPLATE_SOURCE_CHANGED'});
  assert.deepEqual(s.data,current);
 }
 assert.equal(s.writes(),0);
});
test('v2 transfer validates exact fields and canonical bounds; unknown and malformed saved versions remain untouched',()=>{
 const s=setup(),library=s.library;
 const base={format:'routinebound-minute-template',version:2,name:'Portable',week,...details};
 const payloads=[{...base,description:undefined},{...base,goals:undefined},{...base,description:' x '},
  {...base,goals:['x\ny']},{...base,goals:[' x ']},{...base,goals:[] ,id:'old'},
  {...base,preferences:{}},{...base,game:{}},{...base,goals:Array(7).fill('x')}];
 for(const p of payloads)assert.throws(()=>library.importJSON(JSON.stringify(p)),{message:'INVALID_TEMPLATE_JSON'});
 assert.throws(()=>library.importJSON(JSON.stringify({...base,version:3})),{message:'UNSUPPORTED_TEMPLATE_VERSION'});
 s.data.set(s.prefix+'bad',JSON.stringify({version:2,id:'bad',name:'bad',week,description:12,goals:[]}));
 const before=new Map(s.data);assert.equal(library.list().unreadable,2);
 assert.deepEqual(s.data,before);assert.equal(s.writes(),0);
 const max={description:'"'.repeat(500),goals:Array(6).fill('\\'.repeat(120))};
 const entry=library.capture('Bounded',week,max),raw=library.exportJSON(entry);
 assert(raw.length<=minuteTemplateJSONLimit);assert.deepEqual(library.importJSON(raw).goals,max.goals);
});
function mount(s){
 let focused,gameReads=0,applied;
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.textContent='';this.value='';}
  append(...children){this.children.push(...children)}
  replaceChildren(...children){this.children=children}
  setAttribute(name,value){this.attributes[name]=value}
  focus(){focused=this}
 }
 const ids=['m-template-form','m-template-name','m-template-description','m-template-goals','m-template-list','m-template-status'];
 const nodes=Object.fromEntries(ids.map(id=>[id,new Element(id)]));
 const doc={getElementById:id=>nodes[id],createElement:tag=>new Element(tag)};
 const get=id=>nodes['m-template-'+id];
 mountMinuteTemplateLibrary({doc,storage:s.storage,catalog,templatePrefix:s.prefix,getWeek:()=>{gameReads++;return week},canCapture:()=>true,
  previewApplication:proposed=>({ok:true,changed:1,obligations:0,command:{week:proposed}}),
  commitApplication:command=>{applied=command;return {ok:true}}});
 function click(label,index=0){const row=get('list').children[index],button=row.children.find(n=>n.textContent===label);assert(button,label);button.onclick();return row;}
 function submit(form){let prevented=false;form.onsubmit({preventDefault(){prevented=true}});assert(prevented)}
 function edit(){
  const row=click('Editar detalles'),form=row.children[0];
  const [description,goals]=form.children.filter(n=>n.tagName==='label').map(n=>n.children.find(x=>x.tagName==='textarea'));
  const cancel=form.children.find(n=>n.textContent==='Cancelar');assert(description&&goals&&cancel);
  assert.equal(focused,description);return {row,form,description,goals,cancel};
 }
 return {get,click,submit,edit,focused:()=>focused,gameReads:()=>gameReads,applied:()=>applied};
}
test('mounted metadata editor explicitly migrates one record, protects draft and retries quota failure',()=>{
 const s=setup(),x=mount(s),before=new Map(s.data);
 x.get('name').value='Captura pendiente';x.get('description').value='Borrador';
 const a=x.edit();assert.match(a.form.children[0].textContent,/formato 2/);
 a.description.value='No guardar';a.cancel.onclick();assert.deepEqual(s.data,before);
 const b=x.edit();b.description.value=details.description;b.goals.value=details.goals.join('\n');
 x.submit(x.get('form'));assert.match(x.get('status').textContent,/Guarda o cancela/);
 assert.equal(x.gameReads(),0);assert.deepEqual(s.data,before);
 s.fail(true);x.submit(b.form);assert.match(x.get('status').textContent,/No se han podido guardar/);
 assert.deepEqual(s.data,before);assert.equal(b.description.value,details.description);
 s.fail(false);x.submit(b.form);const migrated=s.library.list().entries[0];
 assert.deepEqual(migrated,{...legacy,version:2,...details});
 assert.match(x.get('status').textContent,/actualizada al formato 2/);assert.equal(x.focused(),x.get('list').children[0]);
 assert.equal(x.get('name').value,'Captura pendiente');assert.equal(x.get('description').value,'Borrador');
 const row=x.get('list').children[0];assert(row.children.some(n=>n.textContent===details.description));
 const goals=row.children.find(n=>n.tagName==='ul');assert.deepEqual(goals.children.map(n=>n.textContent),details.goals);
 assert.equal(x.gameReads(),0);before.set(s.key,JSON.stringify(migrated));assert.deepEqual(s.data,before);
});
test('mounted capture and application keep metadata advisory and never expose it to world commands',()=>{
 const s=setup(),x=mount(s);
 x.get('name').value='B nueva';x.get('description').value='  '+details.description+'  ';
 x.get('goals').value='  '+details.goals.join('\n\n')+' ';
 x.submit(x.get('form'));
 const copy=s.library.list().entries.find(e=>e.name==='B nueva');assert(copy);
 assert.equal(copy.version,2);assert.equal(copy.description,details.description);assert.deepEqual(copy.goals,details.goals);
 assert.equal(x.get('name').value,'');assert.equal(x.get('description').value,'');assert.equal(x.get('goals').value,'');
 assert.equal(x.gameReads(),1);
 const before=new Map(s.data),row=x.click('Aplicar ahora',1),confirm=row.children.find(n=>n.textContent==='Confirmar aplicación');
 confirm.onclick();assert.deepEqual(x.applied(),{week});assert.deepEqual(s.data,before);
 assert.equal(x.gameReads(),1);
});
test('mounted metadata editor rejects stale source, preserves unrelated capture draft and renders user text literally',()=>{
 const s=setup(),x=mount(s);
 x.get('name').value='Pendiente';const edit=x.edit();
 edit.description.value='stale';
 s.data.set(s.key,JSON.stringify({...legacy,name:'Otra pestaña'}));
 const before=new Map(s.data);x.submit(edit.form);
 assert.deepEqual(s.data,before);assert.match(x.get('status').textContent,/ha cambiado/);
 assert.equal(x.get('name').value,'Pendiente');
 const next=x.edit();next.description.value='<img src=x onerror=alert(1)>';next.goals.value='Objetivo literal';
 x.submit(next.form);
 assert(x.get('list').children[0].children.some(n=>n.textContent==='<img src=x onerror=alert(1)>'));
 assert.equal(s.library.list().entries[0].description,'<img src=x onerror=alert(1)>');
});

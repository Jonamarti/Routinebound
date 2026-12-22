import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultWeek} from '../web/domain/routines.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix,minuteTemplateJSONLimit} from '../web/application/routine-templates.mjs';
import {mountMinuteTemplateLibrary} from '../web/ui/minute-template-library.mjs';

const week=defaultWeek(),catalog=Object.fromEntries(week.flat().map(id=>[id,{}]));
const payload={format:'routinebound-minute-template',version:1,name:'Rutina de José',week};
const json=JSON.stringify(payload);
function setup(){
 let focused,fail=false,writes=0,gameReads=0;
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.textContent='';this.value='';this.hidden=true;}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(name,value){this.attributes[name]=value;}
  focus(){focused=this;}
 }
 const ids=['m-template-form','m-template-name','m-template-list','m-template-status','m-template-transfer','m-template-import-form','m-template-import-text','m-template-import-file','m-template-read-file','m-template-export-text','m-template-download'];
 const nodes=Object.fromEntries(ids.map(id=>[id,new Element(id)]));
 const doc={getElementById:id=>nodes[id],createElement:tag=>new Element(tag)};
 const gameKey='routinebound-minute-lab-v2',unknownKey=minuteTemplatePrefix+'future';
 const data=new Map([[gameKey,'unchanged game'],[unknownKey,'{"version":99}'],['other-mode','untouched']]);
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem(k,v){if(fail)throw new DOMException('fake','QuotaExceededError');writes++;data.set(k,v);},removeItem:k=>data.delete(k)};
 const lib=id=>createMinuteTemplateLibrary({storage,catalog,newId:()=>id});
 // Preserve explicit coverage of portable v1 payloads from older saves.
 const first={version:1,id:'original',name:payload.name,week},library=lib('copy');
 storage.setItem(minuteTemplatePrefix+first.id,JSON.stringify(first));
 const key=minuteTemplatePrefix+first.id;
 const name=nodes['m-template-name'],list=nodes['m-template-list'],status=nodes['m-template-status'];
 const input=nodes['m-template-import-text'],file=nodes['m-template-import-file'],read=nodes['m-template-read-file'],output=nodes['m-template-export-text'],download=nodes['m-template-download'],transfer=nodes['m-template-transfer'],form=nodes['m-template-import-form'];
 name.value='draft for capture';
 mountMinuteTemplateLibrary({doc,storage,catalog,getWeek:()=>{gameReads++;throw Error('must not read active week');},canCapture:()=>false});
 function submit(){let prevented=false;form.onsubmit({preventDefault(){prevented=true;}});assert(prevented);}
 const click=(label,row=0)=>{const button=list.children[row].children.find(x=>x.textContent===label);assert(button,label);button.onclick();};
 return {first,lib,library,key,data,gameKey,name,list,status,input,file,read,output,download,transfer,submit,click,focused:()=>focused,writes:()=>writes,gameReads:()=>gameReads,fail:()=>{fail=true;},recover:()=>{fail=false;}};
}
test('portable round-trip excludes local ID and any game data, imports with a new ID',()=>{
 const s=setup(),before=new Map(s.data),count=s.writes();
 const text=s.library.exportJSON(s.first);assert.deepEqual(JSON.parse(text),payload);
 assert.deepEqual(s.data,before);assert.equal(s.writes(),count);
 const imported=s.library.importJSON(text);assert.equal(imported.id,'copy');assert.equal(imported.name,s.first.name);assert.deepEqual(imported.week,week);
 before.set(minuteTemplatePrefix+'copy',JSON.stringify(imported));assert.deepEqual(s.data,before);assert.equal(s.writes(),count+1);
 const again=s.lib('another').importJSON(text);assert.equal(again.id,'another');
 assert.equal(s.library.list().entries.length,3);assert.equal(s.library.list().unreadable,1);
});
test('malformed, oversize, wrong kind, invalid weeks, extra fields and unsupported versions do not allocate or write',()=>{
 const s=setup(),before=[...s.data],count=s.writes(),badWeek=structuredClone(week);
 badWeek[2][4]='unknown';
 const invalid=['','{',' '.repeat(minuteTemplateJSONLimit+1),null,JSON.stringify([]),JSON.stringify({...payload,format:'game'}),JSON.stringify({...payload,name:' '}),
  JSON.stringify({...payload,week:badWeek}),JSON.stringify({...payload,week:week.slice(0,6)}),JSON.stringify({...payload,week:[...week.slice(0,6),Array(24).fill(null)]}),JSON.stringify({...payload,id:'original'}),JSON.stringify({...payload,game:{}}),JSON.stringify({...payload,constructor:{}})];
 invalid.push(JSON.stringify({...payload,version:2}));
 for(const raw of invalid)assert.throws(()=>s.library.importJSON(raw),{message:'INVALID_TEMPLATE_JSON'});
 for(const version of [0,3,'1',null])assert.throws(()=>s.library.importJSON(JSON.stringify({...payload,version})),{message:'UNSUPPORTED_TEMPLATE_VERSION'});
 assert.deepEqual([...s.data],before);assert.equal(s.writes(),count);
});
test('ID collision and quota leave original, unknown version and active game untouched',()=>{
 const s=setup(),before=[...s.data],count=s.writes();
 assert.throws(()=>s.lib('original').importJSON(json),{message:'TEMPLATE_ID_CONFLICT'});
 assert.throws(()=>s.lib('future').importJSON(json),{message:'TEMPLATE_ID_CONFLICT'});
 s.fail();assert.throws(()=>s.library.importJSON(json),{name:'QuotaExceededError'});
 assert.deepEqual([...s.data],before);assert.equal(s.writes(),count);
});
test('export rejects stale, missing and corrupt snapshots without writing',()=>{
 for(const raw of [null,'{',JSON.stringify({...payload,version:99}), 'changed']){
  const s=setup();
  if(raw===null)s.data.delete(s.key);
  else s.data.set(s.key,raw==='changed'?JSON.stringify({...s.first,name:'Changed'}):raw);
  const before=[...s.data],count=s.writes();
  assert.throws(()=>s.library.exportJSON(s.first),{message:'TEMPLATE_SOURCE_CHANGED'});
  assert.deepEqual([...s.data],before);assert.equal(s.writes(),count);
 }
});
test('UI exports saved JSON into readonly field and download without touching import or game',()=>{
 const s=setup(),before=[...s.data];s.input.value='draft to import';
 s.click('Exportar JSON');assert.deepEqual(JSON.parse(s.output.value),payload);
 assert.equal(s.download.hidden,false);assert.equal(s.download.download,'routinebound-rutina.json');
 assert.deepEqual(JSON.parse(decodeURIComponent(s.download.href.split(',')[1])),payload);
 assert.equal(s.transfer.open,true);assert.equal(s.focused(),s.output);
 assert.equal(s.input.value,'draft to import');assert.equal(s.name.value,'draft for capture');assert.equal(s.gameReads(),0);
 assert.deepEqual([...s.data],before);
});
test('UI import creates only a new copy, clears input on success and preserves failed input for retry',()=>{
 const s=setup(),before=new Map(s.data),count=s.writes();s.input.value='{';s.submit();
 assert.match(s.status.textContent,/no válido/);assert.equal(s.input.value,'{');assert.equal(s.focused(),s.input);
 s.input.value=JSON.stringify({...payload,version:99});s.submit();
 assert.match(s.status.textContent,/Versión de plantilla no compatible/);assert.notEqual(s.input.value,'');
 s.input.value=json;s.fail();s.submit();assert.match(s.status.textContent,/No se ha podido importar/);assert.equal(s.input.value,json);
 assert.deepEqual(s.data,before);s.recover();s.submit();assert.equal(s.input.value,'');
 assert.equal(s.writes(),count+1);assert.equal(s.list.children.length,2);
 const imported=s.library.list().entries.find(x=>x.id!=='original');assert(imported);assert.deepEqual(imported.week,week);
 before.set(minuteTemplatePrefix+imported.id,JSON.stringify(imported));assert.deepEqual(s.data,before);
 assert.equal(s.name.value,'draft for capture');assert.equal(s.gameReads(),0);assert.match(s.status.textContent,/importada como copia nueva/);
});
test('reading a local file stages text only; explicit import is required',async()=>{
 const s=setup(),before=[...s.data];s.file.files=[{size:json.length,text:async()=>json}];
 await s.read.onclick();assert.equal(s.input.value,json);assert.equal(s.focused(),s.input);
 assert.deepEqual([...s.data],before);assert.match(s.status.textContent,/Archivo leído/);
 s.submit();assert.equal(s.library.list().entries.length,2);
});
test('late, failed or oversized file reads do not replace newer or existing input',async()=>{
 const s=setup(),before=[...s.data];let finish;
 s.file.files=[{size:100,text:()=>new Promise(resolve=>{finish=resolve;})}];
 const pending=s.read.onclick();s.input.value='new draft';s.input.oninput();finish(json);await pending;
 assert.equal(s.input.value,'new draft');
 s.file.files=[{size:minuteTemplateJSONLimit*3+1,text:async()=>{throw Error('must not read');}}];
 await s.read.onclick();assert.match(s.status.textContent,/límite de tamaño/);assert.equal(s.input.value,'new draft');
 s.file.files=[{size:10,text:async()=>{throw Error('read failure');}}];
 await s.read.onclick();assert.match(s.status.textContent,/No se ha podido leer/);assert.equal(s.input.value,'new draft');
 s.file.files=[{size:10,text:async()=>'x'.repeat(minuteTemplateJSONLimit+1)}];
 await s.read.onclick();assert.match(s.status.textContent,/límite de tamaño/);assert.equal(s.input.value,'new draft');
 assert.deepEqual([...s.data],before);
});
test('import or export while editing cannot discard the pending week draft',()=>{
 const s=setup();s.click('Duplicar');
 const rows=s.list.children;assert.equal(rows.length,2);
 s.click('Editar semana');const editor=s.list.children[0].children[0];
 s.input.value=json;const before=[...s.data];s.submit();assert.match(s.status.textContent,/Guarda o cancela/);
 s.click('Exportar JSON',1);assert.match(s.status.textContent,/Guarda o cancela/);
 assert.equal(s.list.children[0].children[0],editor);assert.equal(s.input.value,json);assert.equal(s.output.value,'');
 assert.deepEqual([...s.data],before);
});

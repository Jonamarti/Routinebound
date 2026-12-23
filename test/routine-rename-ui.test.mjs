import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultWeek} from '../web/domain/routines.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix} from '../web/application/routine-templates.mjs';
import {mountMinuteTemplateLibrary} from '../web/ui/minute-template-library.mjs';

const week=defaultWeek(),catalog=Object.fromEntries(week.flat().map(id=>[id,{}]));
function setup(){
 let focused,fail=false;
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.textContent='';this.value='';}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(name,value){this.attributes[name]=value;}
  focus(){focused=this;}
 }
 const nodes=Object.fromEntries(['m-template-form','m-template-name','m-template-list','m-template-status'].map(id=>[id,new Element(id)]));
 const doc={getElementById:id=>nodes[id],createElement:tag=>new Element(tag)};
 const gameKey='routinebound-minute-lab-v2',data=new Map([[gameKey,'unchanged game']]);
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem(k,v){if(fail)throw new DOMException('fake','QuotaExceededError');data.set(k,v);}};
 const library=createMinuteTemplateLibrary({storage,catalog,newId:()=> 'original'});
 const first=library.capture('Rutina',week);
 const name=nodes['m-template-name'],list=nodes['m-template-list'],status=nodes['m-template-status'];
 name.value='draft for capture';
 mountMinuteTemplateLibrary({doc,storage,catalog,getWeek:()=>{throw Error('must not read active week');},canCapture:()=>false});
 function open(){
  const row=list.children[0];
  const button=row.children.find(x=>x.textContent==='Renombrar');assert(button);
  button.onclick();const editor=row.children[0],input=editor.children[0].children.find(x=>x.tagName==='input');
  assert.equal(focused,input);
  const submit=()=>{let prevented=false;editor.onsubmit({preventDefault(){prevented=true;}});assert(prevented);};
  return {row,editor,input,submit,cancel:()=>editor.children.find(x=>x.textContent==='Cancelar').onclick()};
 }
 return {first,data,gameKey,library,name,list,status,open,focused:()=>focused,fail:()=>{fail=true;}};
}
test('rename editor saves on form submit, preserves the capture draft, game and focus',()=>{
 const s=setup(),edit=s.open();assert.equal(edit.input.value,'Rutina');
 edit.input.value='  Trabajo  ';edit.submit();
 const row=s.list.children[0];assert.equal(row.children[0].textContent,'Trabajo');assert.equal(s.focused(),row);
 assert.match(s.status.textContent,/Nombre guardado/);
 assert.equal(s.name.value,'draft for capture');assert.equal(s.data.get(s.gameKey),'unchanged game');
 const saved=s.library.list().entries[0];assert.equal(saved.id,s.first.id);assert.deepEqual(saved.week,week);
});
test('cancel restores the row and never writes or changes the capture draft',()=>{
 const s=setup(),before=[...s.data],edit=s.open();edit.input.value='Discard me';edit.cancel();
 assert.deepEqual([...s.data],before);assert.equal(s.name.value,'draft for capture');
 assert.equal(s.list.children[0].children[0].textContent,'Rutina');assert.equal(s.focused(),s.list.children[0]);
});
test('invalid input or quota preserves storage and the editable draft',()=>{
 const s=setup(),before=[...s.data],edit=s.open();
 edit.input.value='   ';edit.submit();assert.match(s.status.textContent,/80 caracteres/);
 assert.equal(s.list.children[0],edit.row);assert.equal(s.focused(),edit.input);
 edit.input.value='Nuevo';s.fail();edit.submit();assert.match(s.status.textContent,/No se ha podido guardar el nombre/);
 assert.equal(edit.input.value,'Nuevo');assert.equal(s.focused(),edit.input);
 assert.deepEqual([...s.data],before);assert.equal(s.name.value,'draft for capture');
});
test('changed or missing source refreshes the list without overwriting any bytes',()=>{
 for(const changed of [true,false]){
  const s=setup(),edit=s.open(),key=minuteTemplatePrefix+s.first.id;
  if(changed)s.data.set(key,JSON.stringify({...s.first,name:'Otra pestaña'}));else s.data.delete(key);
  const before=[...s.data];edit.input.value='Nuevo';edit.submit();
  assert.match(s.status.textContent,/ha cambiado o ya no está disponible/);
  assert.equal(s.focused(),s.status);assert.deepEqual([...s.data],before);
  assert.equal(s.list.children.length,changed?1:0);
  if(changed)assert.equal(s.list.children[0].children[0].textContent,'Otra pestaña');
  assert.equal(s.name.value,'draft for capture');
 }
});

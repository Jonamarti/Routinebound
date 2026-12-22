import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultWeek} from '../web/domain/routines.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix} from '../web/application/routine-templates.mjs';
import {mountMinuteTemplateLibrary} from '../web/ui/minute-template-library.mjs';

const week=defaultWeek(),catalog=Object.fromEntries(week.flat().map(id=>[id,{}]));
function setup(){
 let focused,fail=false,removes=0;
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.textContent='';this.value='';}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(name,value){this.attributes[name]=value;}
  focus(){focused=this;}
 }
 const nodes=Object.fromEntries(['m-template-form','m-template-name','m-template-list','m-template-status'].map(id=>[id,new Element(id)]));
 const doc={getElementById:id=>nodes[id],createElement:tag=>new Element(tag)};
 const gameKey='routinebound-minute-lab-v2',unknownKey=minuteTemplatePrefix+'future';
 const data=new Map([[gameKey,'unchanged game'],[unknownKey,'{"version":99}'],['other-mode','untouched']]);
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem(k){if(fail)throw new DOMException('fake','SecurityError');removes++;data.delete(k);}};
 const lib=id=>createMinuteTemplateLibrary({storage,catalog,newId:()=>id});
 const first=lib('a').capture('Rutina',week),second=lib('b').capture('Rutina',week),library=lib('unused');
 const key=minuteTemplatePrefix+first.id;
 const name=nodes['m-template-name'],list=nodes['m-template-list'],status=nodes['m-template-status'];
 name.value='draft for capture';
 mountMinuteTemplateLibrary({doc,storage,catalog,getWeek:()=>{throw Error('must not read active week');},canCapture:()=>false});
 function open(){
  const row=list.children[0],button=row.children.find(x=>x.textContent==='Eliminar');assert(button);
  button.onclick();
  const confirm=row.children.find(x=>x.textContent==='Eliminar definitivamente'),cancel=row.children.find(x=>x.textContent==='Cancelar');
  assert(confirm&&cancel);assert.equal(focused,cancel);
  return {row,confirm,cancel};
 }
 return {first,second,key,data,gameKey,unknownKey,library,name,list,status,open,focused:()=>focused,removes:()=>removes,fail:()=>{fail=true;}};
}
test('remove only deletes the exact selected ID, even when names are equal',()=>{
 const s=setup(),before=new Map(s.data);
 s.library.remove(s.first);before.delete(s.key);
 assert.deepEqual(s.data,before);assert.equal(s.removes(),1);
 assert.deepEqual(s.library.list(),{entries:[s.second],unreadable:1});
 assert.throws(()=>s.library.remove(s.first),{message:'TEMPLATE_SOURCE_CHANGED'});
 assert.equal(s.removes(),1);
});
test('missing, corrupt, future or changed source is not deleted',()=>{
 for(const raw of [null,'{','{"version":99}', 'changed']){
  const s=setup();
  if(raw===null)s.data.delete(s.key);
  else s.data.set(s.key,raw==='changed'?JSON.stringify({...s.first,name:'Changed elsewhere'}):raw);
  const before=[...s.data];
  assert.throws(()=>s.library.remove(s.first),{message:'TEMPLATE_SOURCE_CHANGED'});
  assert.deepEqual([...s.data],before);assert.equal(s.removes(),0);
 }
});
test('invalid selection or storage error leaves every key unchanged',()=>{
 const s=setup(),before=[...s.data];
 assert.throws(()=>s.library.remove({...s.first,id:'../other-mode'}),{message:'INVALID_TEMPLATE'});
 assert.throws(()=>s.library.remove({...s.first,week:[]}),{message:'INVALID_TEMPLATE'});
 s.fail();assert.throws(()=>s.library.remove(s.first),{name:'SecurityError'});
 assert.deepEqual([...s.data],before);assert.equal(s.removes(),0);
});
test('opening deletion and cancelling make no writes, and restore row focus',()=>{
 const s=setup(),before=[...s.data],edit=s.open();
 assert.deepEqual([...s.data],before);assert.equal(s.removes(),0);
 assert.match(edit.row.children[0].textContent,/Rutina/);
 edit.cancel.onclick();
 assert.deepEqual([...s.data],before);assert.equal(s.removes(),0);
 assert.equal(s.list.children.length,2);assert.equal(s.focused(),s.list.children[0]);
 assert.equal(s.name.value,'draft for capture');
});
test('explicit confirmation removes one copy, preserves draft and focuses status',()=>{
 const s=setup(),before=new Map(s.data),edit=s.open();
 edit.confirm.onclick();before.delete(s.key);
 assert.deepEqual(s.data,before);assert.equal(s.removes(),1);
 assert.equal(s.list.children.length,1);assert.deepEqual(s.library.list().entries,[s.second]);
 assert.match(s.status.textContent,/Plantilla eliminada/);assert.equal(s.focused(),s.status);
 assert.equal(s.name.value,'draft for capture');assert.equal(s.data.get(s.gameKey),'unchanged game');
});
test('stale confirmation refreshes list without deleting another tab’s change',()=>{
 const s=setup(),edit=s.open();
 s.data.set(s.key,JSON.stringify({...s.first,name:'Changed elsewhere'}));
 const before=[...s.data];edit.confirm.onclick();
 assert.deepEqual([...s.data],before);assert.equal(s.removes(),0);
 assert.match(s.status.textContent,/ha cambiado o ya no está disponible/);
 assert.equal(s.list.children.length,2);assert.equal(s.focused(),s.status);
});
test('storage failure keeps confirmation and safely focuses cancel',()=>{
 const s=setup(),edit=s.open(),before=[...s.data];s.fail();edit.confirm.onclick();
 assert.deepEqual([...s.data],before);assert.equal(s.removes(),0);
 assert.equal(s.list.children[0],edit.row);assert.equal(s.focused(),edit.cancel);
 assert.match(s.status.textContent,/No se ha podido eliminar/);
 edit.cancel.onclick();assert.equal(s.list.children.length,2);
});

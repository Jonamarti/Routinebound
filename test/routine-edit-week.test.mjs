import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultWeek} from '../web/domain/routines.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix} from '../web/application/routine-templates.mjs';
import {mountMinuteTemplateLibrary} from '../web/ui/minute-template-library.mjs';

const week=defaultWeek(),catalog=Object.fromEntries(week.flat().map(id=>[id,{}]));
const copy=w=>w.map(day=>[...day]);
function setup(){
 let focused,fail=false,writes=0,gameReads=0;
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
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem(k,v){if(fail)throw new DOMException('fake','QuotaExceededError');writes++;data.set(k,v);},removeItem:k=>data.delete(k)};
 const lib=id=>createMinuteTemplateLibrary({storage,catalog,newId:()=>id});
 const first=lib('a').capture('A',week),second=lib('b').capture('B',week),library=lib('unused');
 const key=minuteTemplatePrefix+first.id;
 const name=nodes['m-template-name'],list=nodes['m-template-list'],status=nodes['m-template-status'],form=nodes['m-template-form'];
 name.value='draft for capture';
 mountMinuteTemplateLibrary({doc,storage,catalog,activityLabel:id=>'label:'+id,getWeek:()=>{gameReads++;throw Error('must not read active week');},canCapture:()=>true});
 function submit(form){let prevented=false;form.onsubmit({preventDefault(){prevented=true;}});assert(prevented);}
 function open(){
  const row=list.children[0],button=row.children.find(x=>x.textContent==='Editar semana');assert(button);
  button.onclick();const editor=row.children[0];
  const [day,hour,action]=editor.children.filter(x=>x.tagName==='label').map(x=>x.children.find(n=>n.tagName==='select'));
  const summary=editor.children.find(x=>x.attributes?.role==='status');
  const cancel=editor.children.find(x=>x.textContent==='Cancelar');assert(day&&hour&&action&&summary&&cancel);
  assert.equal(focused,day);
  function choose(node,value){node.value=String(value);node.onchange();}
  return {row,editor,day,hour,action,summary,choose,submit:()=>submit(editor),cancel:()=>cancel.onclick()};
 }
 return {first,second,key,data,gameKey,unknownKey,library,name,list,status,form,open,submit,focused:()=>focused,writes:()=>writes,gameReads:()=>gameReads,fail:()=>{fail=true;},recover:()=>{fail=false;}};
}
test('replaceWeek writes only selected ID, clones nested blocks and retains name and game bytes',()=>{
 const s=setup(),before=new Map(s.data),count=s.writes(),draft=copy(week);
 draft[0][0]='rest';draft[6][23]='study';
 const updated=s.library.replaceWeek(s.first,draft);
 assert.equal(updated.id,s.first.id);assert.equal(updated.name,s.first.name);
 assert.deepEqual(updated.week,draft);assert.deepEqual(s.first.week,week);assert.equal(s.writes(),count+1);
 before.set(s.key,JSON.stringify(updated));assert.deepEqual(s.data,before);
 draft[0][0]='work';updated.week[6][23]='water';
 const reloaded=s.library.list().entries;
 assert.equal(reloaded[0].week[0][0],'rest');assert.equal(reloaded[0].week[6][23],'study');
 assert.deepEqual(reloaded[1],s.second);
});
test('unchanged week is a no-op, invalid dense weeks are rejected without writes',()=>{
 const s=setup(),before=[...s.data],count=s.writes(),sparse=copy(week),unknown=copy(week),nonString=copy(week);
 delete sparse[0][0];unknown[2][4]='unknown';nonString[1][2]=123;
 assert.deepEqual(s.library.replaceWeek(s.first,copy(week)),s.first);
 for(const draft of [null,[],week.slice(0,6),sparse,unknown,nonString]){
  assert.throws(()=>s.library.replaceWeek(s.first,draft),{message:'INVALID_TEMPLATE'});
 }
 assert.deepEqual([...s.data],before);assert.equal(s.writes(),count);
});
test('stale or unreadable source never overwritten, even for an unchanged draft',()=>{
 for(const raw of [null,'{','{"version":99}','renamed','changed-week']){
  const s=setup();
  if(raw===null)s.data.delete(s.key);
  else if(raw==='renamed')s.data.set(s.key,JSON.stringify({...s.first,name:'Changed'}));
  else if(raw==='changed-week'){const w=copy(week);w[0][0]='rest';s.data.set(s.key,JSON.stringify({...s.first,week:w}));}
  else s.data.set(s.key,raw);
  const before=[...s.data],count=s.writes();
  assert.throws(()=>s.library.replaceWeek(s.first,copy(week)),{message:'TEMPLATE_SOURCE_CHANGED'});
  assert.deepEqual([...s.data],before);assert.equal(s.writes(),count);
 }
});
test('quota failure preserves all keys and caller draft',()=>{
 const s=setup(),before=[...s.data],count=s.writes(),draft=copy(week);draft[1][1]='rest';s.fail();
 assert.throws(()=>s.library.replaceWeek(s.first,draft),{name:'QuotaExceededError'});
 assert.equal(draft[1][1],'rest');assert.deepEqual([...s.data],before);assert.equal(s.writes(),count);
});
test('week editor stages multiple days and hours, saves once, leaves capture draft and game alone',()=>{
 const s=setup(),before=[...s.data],count=s.writes(),e=s.open();
 assert.equal(e.action.value,week[0][0]);assert.equal(e.day.children.length,7);assert.equal(e.hour.children.length,24);
 assert(e.action.children.some(x=>x.value==='rest'&&x.textContent==='label:rest'));
 e.choose(e.action,'rest');e.choose(e.hour,1);e.choose(e.action,'study');e.choose(e.day,6);e.choose(e.hour,23);e.choose(e.action,'work');
 e.choose(e.day,0);e.choose(e.hour,0);assert.equal(e.action.value,'rest');
 assert.match(e.summary.textContent,/3 de 168/);assert.deepEqual([...s.data],before);
 e.submit();assert.equal(s.writes(),count+1);
 const result=s.library.list().entries[0],expected=copy(week);
 expected[0][0]='rest';expected[0][1]='study';expected[6][23]='work';
 assert.deepEqual(result.week,expected);assert.equal(result.id,s.first.id);
 assert.deepEqual(s.library.list().entries[1],s.second);
 assert.equal(s.name.value,'draft for capture');assert.equal(s.gameReads(),0);
 assert.equal(s.data.get(s.gameKey),'unchanged game');assert.equal(s.focused(),s.list.children[0]);
 assert.match(s.status.textContent,/Semana guardada/);
});
test('cancel discards every pending edit and prevents other actions from silently losing it',()=>{
 const s=setup(),before=[...s.data],e=s.open();
 e.choose(e.action,'rest');
 const other=s.list.children[1];
 for(const label of ['Duplicar','Renombrar','Editar semana','Eliminar']){
  other.children.find(x=>x.textContent===label).onclick();
  assert.equal(s.list.children[0],e.row);
 }
 s.submit(s.form);assert.equal(s.gameReads(),0);assert.match(s.status.textContent,/Guarda o cancela/);
 assert.equal(e.action.value,'rest');
 e.cancel();assert.deepEqual([...s.data],before);assert.equal(s.focused(),s.list.children[0]);
 assert.equal(s.name.value,'draft for capture');
 const next=s.open();assert.equal(next.action.value,week[0][0]);next.cancel();
});
test('storage failure keeps a recoverable draft and successful retry writes only once',()=>{
 const s=setup(),before=[...s.data],count=s.writes(),e=s.open();
 e.choose(e.action,'rest');s.fail();e.submit();
 assert.deepEqual([...s.data],before);assert.equal(s.focused(),e.action);
 assert.match(s.status.textContent,/No se ha podido guardar/);assert.equal(e.action.value,'rest');
 s.recover();e.submit();assert.equal(s.writes(),count+1);
 assert.equal(s.library.list().entries[0].week[0][0],'rest');
});
test('stale edit refreshes safely and does not recreate missing templates',()=>{
 for(const changed of [true,false]){
  const s=setup(),e=s.open();e.choose(e.action,'rest');
  if(changed)s.data.set(s.key,JSON.stringify({...s.first,name:'Changed elsewhere'}));else s.data.delete(s.key);
  const before=[...s.data],count=s.writes();e.submit();
  assert.deepEqual([...s.data],before);assert.equal(s.writes(),count);assert.equal(s.focused(),s.status);
  assert.match(s.status.textContent,/ha cambiado o ya no está disponible/);
  assert.equal(s.list.children.length,changed?2:1);assert.equal(s.name.value,'draft for capture');
 }
});

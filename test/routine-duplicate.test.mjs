import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,minuteDurations} from '../web/application/minute-engine.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix} from '../web/application/routine-templates.mjs';
const world=createMinuteGame({profile:'basic'});
function worldStorage(){
 const key='routinebound-minute-lab-v2';
 const data=new Map([[key,JSON.stringify(world)]]);
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
 const lib=(id,connection=storage)=>createMinuteTemplateLibrary({storage:connection,catalog:minuteDurations,newId:()=>id});
 return {key,data,storage,lib};
}
test('duplicate uses the selected snapshot, a fresh id and independent nested arrays',()=>{
 const {key,data,lib}=worldStorage();
 const base=lib('original').capture('Rutina',world.week);
 const originalKey=minuteTemplatePrefix+base.id;
 const before=data.get(originalKey);
 const selected=lib('copy').list().entries[0];
 const copy=lib('copy').duplicate(selected,'  Copia  ');
 assert.equal(copy.id,'copy');assert.equal(copy.name,'Copia');
 assert.deepEqual(copy.week,base.week);assert.notEqual(copy.week[1],selected.week[1]);
 copy.week[1][10]='water';
 const fresh=lib('fresh').list();
 assert.deepEqual(fresh.entries.find(r=>r.id==='copy').week,world.week);
 assert.equal(data.get(originalKey),before);
 assert.equal(data.get(key),JSON.stringify(world));
});
test('a stale selection, missing or unreadable source never creates or replaces anything',()=>{
 const {data,lib}=worldStorage();
 const base=lib('original').capture('Rutina',world.week);
 const k=minuteTemplatePrefix+base.id;
 for(const replacement of [null,'{','{"version":99}',JSON.stringify({...base,name:'Renombrada en otra pestaña'})]){
  if(replacement===null)data.delete(k);else data.set(k,replacement);
  const bytes=[...data];
  assert.throws(()=>lib('copy').duplicate(base,'Copia'),{message:'TEMPLATE_SOURCE_CHANGED'});
  assert.deepEqual([...data],bytes);
 }
});
test('same id or exhausted quota rejects without modifying source or active game',()=>{
 const {data,storage,lib}=worldStorage();
 const base=lib('original').capture('Rutina',world.week),before=[...data];
 assert.throws(()=>lib('original').duplicate(base,'Copia'),{message:'TEMPLATE_ID_CONFLICT'});
 const quota={...storage,setItem(){throw new DOMException('fake','QuotaExceededError')}};
 assert.throws(()=>lib('copy',quota).duplicate(base,'Copia'),{name:'QuotaExceededError'});
 assert.deepEqual([...data],before);
});

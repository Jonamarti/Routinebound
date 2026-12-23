import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultWeek} from '../web/domain/routines.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix} from '../web/application/routine-templates.mjs';

const week=defaultWeek();
const catalog=Object.fromEntries(week.flat().map(id=>[id,{}]));
function fixture(){
 const gameKey='routinebound-minute-lab-v2';
 const data=new Map([[gameKey,'unchanged active game'],['other-mode','untouched']]);
 let writes=0,fail=false;
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem(k,v){if(fail)throw new DOMException('fake','QuotaExceededError');writes++;data.set(k,v);}};
 const lib=id=>createMinuteTemplateLibrary({storage,catalog,newId:()=>id});
 const first=lib('original').capture('Rutina',week);
 const second=lib('other').capture('Otra',week);
 return {gameKey,data,lib,first,second,writes:()=>writes,fail:()=>{fail=true;}};
}
test('rename preserves id and all weekly blocks, changes one key, survives reload',()=>{
 const {data,lib,first,second,writes}=fixture();
 const before=new Map(data),count=writes();
 const renamed=lib('unused').rename(first,'  Nueva rutina  ');
 assert.equal(renamed.id,first.id);assert.equal(renamed.name,'Nueva rutina');
 assert.deepEqual(renamed.week,first.week);assert.equal(first.name,'Rutina');
 assert.equal(writes(),count+1);assert.equal(data.size,before.size);
 for(const [key,value] of before)if(key!==minuteTemplatePrefix+first.id)assert.equal(data.get(key),value);
 assert.deepEqual(lib('reload').list().entries,[renamed,second]);
 renamed.week[0][0]='rest';
 assert.deepEqual(lib('reload').list().entries[0].week,first.week);
});
test('unchanged name is a no-op, but still rejects a stale snapshot',()=>{
 const {data,lib,first,writes}=fixture();const before=[...data],count=writes();
 assert.deepEqual(lib('unused').rename(first,' Rutina '),first);
 assert.deepEqual([...data],before);assert.equal(writes(),count);
 lib('unused').rename(first,'Changed');
 const after=[...data];
 assert.throws(()=>lib('unused').rename(first,'Rutina'),{message:'TEMPLATE_SOURCE_CHANGED'});
 assert.deepEqual([...data],after);
});
test('invalid names, invalid selection and quota cannot replace a stored copy',()=>{
 const {data,lib,first,writes,fail}=fixture();const before=[...data],count=writes();
 for(const name of ['', '   ', 'x'.repeat(81),null,42]){
  assert.throws(()=>lib('unused').rename(first,name),{message:'INVALID_TEMPLATE'});
 }
 assert.throws(()=>lib('unused').rename({...first,week:[]},'Changed'),{message:'INVALID_TEMPLATE'});
 fail();assert.throws(()=>lib('unused').rename(first,'Changed'),{name:'QuotaExceededError'});
 assert.deepEqual([...data],before);assert.equal(writes(),count);
});
test('missing, corrupt or changed selected source is never recreated or overwritten',()=>{
 for(const mode of ['missing','corrupt','changed']){
  const {data,lib,first,writes}=fixture();const k=minuteTemplatePrefix+first.id;
  if(mode==='missing')data.delete(k);
  else data.set(k,mode==='corrupt'?'{':JSON.stringify({...first,name:'Another tab'}));
  const before=[...data],count=writes();
  assert.throws(()=>lib('unused').rename(first,'Changed'),{message:'TEMPLATE_SOURCE_CHANGED'});
  assert.deepEqual([...data],before);assert.equal(writes(),count);
 }
});
test('duplicate still creates a fresh independent copy from the renamed snapshot',()=>{
 const {data,lib,first}=fixture();
 const renamed=lib('unused').rename(first,'Changed');
 assert.throws(()=>lib('copy').duplicate(first,'Copy'),{message:'TEMPLATE_SOURCE_CHANGED'});
 const before=data.get(minuteTemplatePrefix+renamed.id);
 const copy=lib('copy').duplicate(renamed,'Copy');
 assert.equal(copy.id,'copy');assert.deepEqual(copy.week,renamed.week);
 assert.equal(data.get(minuteTemplatePrefix+renamed.id),before);
});

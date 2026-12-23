import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,minuteDurations} from '../web/application/minute-engine.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix} from '../web/application/routine-templates.mjs';
function memory(){
 const data=new Map();
 return {data,get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
}
const base=createMinuteGame({profile:'basic'});
const adapted=(storage,id)=>createMinuteTemplateLibrary({storage,catalog:minuteDurations,newId:()=>id});
test('different tabs create durable independent copies, never the active save',()=>{
 const storage=memory(),gameKey='routinebound-minute-lab-v2',before=JSON.stringify(base);
 storage.setItem(gameKey,before);
 const tabA=adapted(storage,'a'),tabB=adapted(storage,'b');
 const r=executeMinuteCommand(base,{type:'routine.set',day:1,hour:11,id:'study'});assert(r.ok);
 const a=tabA.capture('  Estudio  ',r.state.week),b=tabB.capture('Segunda',base.week);
 a.week[1][11]='water';b.week[1][11]='train';
 const got=adapted(storage,'c').list();
 assert.deepEqual(got.entries.map(x=>[x.name,x.week[1][11]]),[['Estudio','study'],['Segunda',base.week[1][11]]]);
 assert.equal(storage.getItem(gameKey),before);
 assert.deepEqual(Object.keys(got.entries[0]).sort(),['description','goals','id','name','version','week']);
 assert.equal(got.entries[0].version,2);assert.equal(got.entries[0].description,'');assert.deepEqual(got.entries[0].goals,[]);
});
test('invalid name, duplicate and injected quota preserve existing bytes and unknown versions',()=>{
 const storage=memory(),a=adapted(storage,'a');a.capture('Original',base.week);
 storage.setItem(minuteTemplatePrefix+'future','{"version":99}');
 const before=[...storage.data.entries()];
 assert.throws(()=>a.capture('Again',base.week),/TEMPLATE_ID_CONFLICT/);
 assert.throws(()=>a.capture('  ',base.week),/INVALID_TEMPLATE/);
 assert.throws(()=>a.capture('Invalid week',[...base.week.slice(0,6)]),/INVALID_TEMPLATE/);
 const failing={...storage,setItem(){throw new DOMException('fake quota test','QuotaExceededError')}};
 assert.throws(()=>adapted(failing,'b').capture('Second',base.week),{name:'QuotaExceededError'});
 assert.equal(a.list().unreadable,1);
 assert.deepEqual([...storage.data.entries()],before);
});

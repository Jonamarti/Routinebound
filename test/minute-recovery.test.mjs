import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {minuteSaveKey} from '../web/minute-lab.mjs';
import {recoveryStorage,importRecovery,listRecoveries,recoveryIdFromSearch} from '../web/ui/minute-recovery.mjs';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
function store(data=new Map(),fail=false){
 return {data,get length(){return data.size},key:i=>[...data.keys()][i]??null,getItem:k=>data.get(k)??null,setItem:(k,v)=>{if(fail)throw Error('quota');data.set(k,String(v));},removeItem:k=>data.delete(k)};
}
const initial=createMinuteGame({profile:'basic',walking:true,place:'work',food:true,minute:420});
const started=executeMinuteCommand(initial,{type:'activity.start',id:'domestic.buy',quantities:{rice:2,vegetables:2}}).state;
const recovered=executeMinuteCommand(started,{type:'routine.advance',minutes:20}).state;
const winner=JSON.stringify(executeMinuteCommand(started,{type:'routine.advance',minutes:1}).state);
const raw=JSON.stringify(recovered);
test('explicit import creates a separate native save and leaves winning regular save byte-identical',()=>{
 const s=store(new Map([[minuteSaveKey,winner],['unrelated','untouched']]));
 const id=importRecovery(s,raw,()=>a);assert.equal(id,a);
 const copy=recoveryStorage(s,id);
 assert.deepEqual(JSON.parse(copy.getItem(minuteSaveKey)),recovered);
 assert.equal(s.getItem(minuteSaveKey),winner);assert.equal(s.getItem('unrelated'),'untouched');
 assert.deepEqual(listRecoveries(s),[a]);
 copy.setItem('routine-template-example','new');assert.equal(s.getItem('routine-template-example'),null);
 assert.deepEqual(new Set(Array.from({length:copy.length},(_,i)=>copy.key(i))),new Set([minuteSaveKey,'routine-template-example']));
 copy.removeItem('routine-template-example');assert.equal(copy.length,1);
});
test('malformed, unsupported and quota failures never overwrite an existing slot',()=>{
 const s=store(new Map([[minuteSaveKey,winner]]));importRecovery(s,raw,()=>a);const before=[...s.data];
 for(const input of [raw.slice(0,-8),JSON.stringify({format:'hybrid-pilot-1'}),''])assert.throws(()=>importRecovery(s,input,()=>b));
 assert.throws(()=>importRecovery(s,raw,()=>a));assert.deepEqual([...s.data],before);
 const full=store(new Map(before),true);assert.throws(()=>importRecovery(full,raw,()=>b));assert.deepEqual([...full.data],before);
});
test('invalid or ambiguous recovery URLs fail closed and namespaces cannot escape',()=>{
 assert.equal(recoveryIdFromSearch(''),null);
 assert.equal(recoveryIdFromSearch('?recovery='+a),a);
 for(const q of ['?recovery=','?recovery=main','?recovery='+a+'&recovery='+b])assert.throws(()=>recoveryIdFromSearch(q));
 assert.throws(()=>recoveryStorage(store(),'../'+a));
});

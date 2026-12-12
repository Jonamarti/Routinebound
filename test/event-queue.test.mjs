import test from 'node:test';
import assert from 'node:assert/strict';
import {EventQueue,createWorldBoundaryPlan} from '../web/application/event-queue.mjs';
import {MAX_MINUTE,nextBoundary} from '../web/domain/clock.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {loadMinuteGame} from '../web/application/minute-engine.mjs';

const social=m=>nextBoundary(m,15);
const event=(key,minute,phase=0)=>({key,minute,phase});
test('event queue orders exact minutes, phase and locale-independent stable keys',()=>{
 const q=new EventQueue();
 for(const x of [event('z',10),event('a',10,1),event('b',10),event('early',3),event('A',10)])
  q.set(x.key,x.minute,x.phase);
 assert.deepEqual(Array.from({length:5},()=>q.pop()),[
  event('early',3),event('A',10),event('b',10),event('z',10),event('a',10,1)]);
 assert.equal(q.size,0);assert.equal(q.pop(),null);
});
test('replanning and cancellation invalidate immediately without stale entries or cross-queue aliases',()=>{
 const q=new EventQueue(),other=new EventQueue();
 const obsolete=q.set('actor:m:arrival',100);
 other.set('actor:m:arrival',100);
 q.set('actor:f:arrival',70);
 q.set(obsolete.key,40);
 assert.equal(q.size,2);assert.equal(q.peek().minute,40);
 assert.throws(()=>{obsolete.minute=1;},TypeError);
 q.set(obsolete.key,90);
 assert.equal(q.peek().minute,70);
 assert.equal(q.cancel(obsolete.key),true);
 assert.equal(q.cancel(obsolete.key),false);
 assert.deepEqual(q.pop(),event('actor:f:arrival',70));assert.equal(q.pop(),null);
 assert.deepEqual(other.pop(),event(obsolete.key,100));
});
test('invalid updates leave the old deadline intact and reject out-of-horizon minutes',()=>{
 const q=new EventQueue();q.set('actor',12);
 for(const args of [['actor',-1],['actor',MAX_MINUTE+1],['actor',1.5],['actor',10,-1],['',10]])
  assert.throws(()=>q.set(...args),/INVALID_EVENT_DEADLINE/);
 assert.deepEqual(q.pop(),event('actor',12));
});
test('indexed heap matches a stable sorted oracle through seeded replan/cancel/pop operations',()=>{
 const q=new EventQueue(),oracle=new Map();
 let seed=1234567;
 const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 const sorted=()=>[...oracle.values()].sort((a,b)=>a.minute-b.minute||a.phase-b.phase||(a.key<b.key?-1:a.key>b.key?1:0));
 for(let i=0;i<2500;i++){
  const key='actor:'+rand(127),op=rand(7);
  if(op<4){const x=event(key,rand(300),rand(4));q.set(x.key,x.minute,x.phase);oracle.set(key,x);}
  else if(op<6)assert.equal(q.cancel(key),oracle.delete(key));
  else{const x=sorted()[0]??null;assert.deepEqual(q.pop(),x);if(x)oracle.delete(x.key);}
  assert.equal(q.size,oracle.size);assert.deepEqual(q.peek(),sorted()[0]??null);
 }
 while(oracle.size){const x=sorted()[0];assert.deepEqual(q.pop(),x);oracle.delete(x.key);}
});
test('world queue exactly matches strict legacy boundaries, including a tied end and clock horizon',()=>{
 for(const [from,end] of [[0,1],[0,15],[0,16],[14,45],[15,60],[1438,1457],[MAX_MINUTE-24,MAX_MINUTE]]){
  const p=createWorldBoundaryPlan(from,end,social);
  let current=from;
  while(current<end){
   const b=social(current),stop=Math.min(end,b??end);
   assert.equal(p.nextMinute,stop);
   assert.equal(p.reconcile(stop),stop===b);current=stop;
  }
  assert.equal(p.nextMinute,null);
 }
});
test('an early stop does not consume a social deadline; rebuilding from a saved committed minute is exact',()=>{
 const p=createWorldBoundaryPlan(8,30,social);
 assert.equal(p.reconcile(10),false);assert.equal(p.nextMinute,15);
 assert.throws(()=>p.reconcile(9),/UNRECONCILED_WORLD_BOUNDARY/);
 assert.throws(()=>p.reconcile(16),/UNRECONCILED_WORLD_BOUNDARY/);
 const rebuilt=createWorldBoundaryPlan(10,30,social);
 assert.equal(rebuilt.nextMinute,p.nextMinute);
 for(const minute of [15,30]){assert.equal(p.reconcile(minute),true);assert.equal(rebuilt.reconcile(minute),true);}
 assert.equal(p.nextMinute,null);assert.equal(rebuilt.nextMinute,null);
});
test('100 NPC social world preserves all committed individual states across an irregular save boundary',()=>{
 const initial=benchmarkWorld({npcs:100,social:true,studentJobs:true});
 const original=structuredClone(initial),whole=benchmarkAdvance(initial,1440);
 const first=benchmarkAdvance(initial,713),reloaded=loadMinuteGame(JSON.stringify(first.state));
 const second=benchmarkAdvance(reloaded,727);
 assert.deepEqual(second.state,whole.state);assert.deepEqual(initial,original);
 assert.equal(Object.keys(second.state.population.actors).length,100);
 for(const id of Object.keys(whole.npcReports)){
  const a=first.npcReports[id],b=second.npcReports[id],c=whole.npcReports[id];
  assert.equal(a.elapsed+b.elapsed,c.elapsed);assert.equal(a.paid+b.paid,c.paid);
  assert.deepEqual([...a.receipts,...b.receipts],c.receipts);
 }
 assert.deepEqual(benchmarkAdvance(initial,1440),whole);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {cloneGuardedPlain,collectCloneCorpus,runNpcCloneLab} from '../scripts/benchmark-npc-clone.mjs';

test('experimental guarded clone preserves detached ordinary data, sparse arrays, special scalars and key order',()=>{
 const input={version:'fixture',negativeZero:-0,missing:undefined,huge:17n,nan:NaN,inf:Infinity,items:[{x:1},,null],nested:{n:2}};
 const stats={plain:0,native:0},copy=cloneGuardedPlain(input,stats);
 assert.deepEqual(copy,structuredClone(input));
 assert.deepEqual(Object.keys(copy),Object.keys(input));
 assert.equal(Object.hasOwn(copy,'missing'),true);assert(Object.is(copy.negativeZero,-0));assert.equal(1 in copy.items,false);
 copy.items[0].x=5;copy.nested.n=6;
 assert.equal(input.items[0].x,1);assert.equal(input.nested.n,2);
 assert.deepEqual(stats,{plain:1,native:0});
});
test('experimental guarded clone falls back for aliases, cycles, exotic or accessor objects without splitting the graph',()=>{
 const shared={n:1},aliased={a:shared,b:shared};aliased.self=aliased;
 const stats={plain:0,native:0},copy=cloneGuardedPlain(aliased,stats);
 assert.equal(copy.a,copy.b);assert.equal(copy.self,copy);assert.notEqual(copy.a,shared);
 const exotic={when:new Date('2030-01-01'),map:new Map([['k',1]]),bytes:new Uint8Array([1,2])};
 assert.deepEqual(cloneGuardedPlain(exotic,stats),structuredClone(exotic));
 let reads=0;const accessor={get x(){reads++;return 7;}};
 assert.deepEqual(cloneGuardedPlain(accessor,stats),{x:7});assert.equal(reads,1);
 const unusual=JSON.parse('{"__proto__":{"x":1}}');
 const native=cloneGuardedPlain(unusual,stats);assert.equal(Object.getPrototypeOf(native),Object.prototype);
 assert.deepEqual(native,structuredClone(unusual));
 assert.deepEqual(stats,{plain:0,native:4});
});
test('clone lab uses actual 100-NPC social-world snapshots and verifies candidates before paired timing',()=>{
 const result=runNpcCloneLab({npcs:100,pairs:3,iterations:2});
 assert.equal(result.actors,100*result.boundaries.length);
 assert.equal(result.eligible,result.actors);assert.equal(result.fallback,0);
 assert.equal(Object.values(result.activities).reduce((a,b)=>a+b,0),result.actors);
 assert(result.activities.travel>0);assert(result.activities.work>0);
 for(const key of ['guarded','prequalified']){
  assert.equal(result[key].samples.length,3);
  assert(result[key].ratioMedian>0);
 }
 console.log('CLONE_LAB '+JSON.stringify(result));
 assert.throws(()=>collectCloneCorpus({npcs:2,boundaries:[15,0]}));
});

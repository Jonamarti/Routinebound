import test from 'node:test';
import assert from 'node:assert/strict';
import {npcFoodSourceBounds} from '../web/debug/nutrition-intake.mjs';
import {createNpcFood,prepareNpcMeal,consumeNpcMeal,receiveNpcFoodAid} from '../web/domain/npc-food.mjs';

const actor=(minute,npcFood)=>({timeline:{minute},npcFood});
const analyze=(a,b)=>npcFoodSourceBounds('a',a,b);
const eat=(s,n,minute)=>{for(let i=0;i<n;i++)s=consumeNpcMeal(s,minute);return s;};
const initial=createNpcFood(0);
test('a meal drawn only from donated stock is certain but stock alone is not intake',()=>{
 const stock=receiveNpcFoodAid(initial,4,1);
 let r=analyze(actor(0,initial),actor(1,stock));
 assert.deepEqual([r.portions,r.donated,r.purchased],[0,{min:0,max:0},{min:0,max:0}]);
 r=analyze(actor(1,stock),actor(2,eat(stock,2,2)));
 assert.deepEqual([r.portions,r.donated,r.purchased],[2,{min:2,max:2},{min:0,max:0}]);
});
test('pooled stock bounds partial consumption and recovers source totals only when forced',()=>{
 const paid=prepareNpcMeal(initial,'10000',1).state;
 const mixed=receiveNpcFoodAid(paid,4,2);
 const partial=analyze(actor(2,mixed),actor(9,eat(mixed,6,9)));
 assert.deepEqual([partial.donated,partial.purchased],[{min:0,max:4},{min:2,max:6}]);
 const end=eat(mixed,mixed.reserve,10);
 const all=analyze(actor(2,mixed),actor(10,JSON.parse(JSON.stringify(end))));
 assert.deepEqual([all.donated,all.purchased],[{min:4,max:4},{min:paid.purchased,max:paid.purchased}]);
});
test('rejects rewind and a changed ledger without an elapsed observation window',()=>{
 const stock=receiveNpcFoodAid(initial,1,1);
 assert.throws(()=>analyze(actor(1,stock),actor(2,initial)),{code:'INVALID_INTAKE_CONTINUITY'});
 assert.throws(()=>analyze(actor(1,initial),actor(1,stock)),{code:'INVALID_INTAKE_CONTINUITY'});
 assert.equal(analyze(actor(0,undefined),actor(1,stock)).status,'unobserved');
});

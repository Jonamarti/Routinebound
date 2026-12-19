import test from 'node:test';
import assert from 'node:assert/strict';
import {createNpcFood,validateNpcFood,quoteNpcMeal,prepareNpcMeal,consumeNpcMeal,receiveNpcFoodAid,npcFoodRules} from '../web/domain/npc-food.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';

import {intakeCheckpoint,consumedWithin} from '../web/debug/nutrition-intake.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const before=structuredClone(s),r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.deepEqual(r.state,before);assert.deepEqual(s,before);};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
const meal=(s,money,minute)=>prepareNpcMeal(s,money,minute);
const eatAll=(s,minute)=>{while(s.reserve)s=consumeNpcMeal(s,minute);return s;};
const monday=8640; // 2030-01-07; epoch is Tuesday

test('new aggregate inventory has no free food and spends at most the weekly cap',()=>{
 const s=createNpcFood(0);
 assert.equal(s.reserve,0);assert.equal(s.totalSpentCents,'0');
 assert.equal(npcFoodRules.portionCostCents,'220');
 const r=meal(s,'10000',0);
 assert.equal(r.state.reserve,20);assert.equal(r.state.weekSpentCents,'4400');
 assert.equal(r.liquidCents,'5600');
 assert.equal(r.receipts.length,1);assert.equal(r.receipts[0].reason,'npc.food.purchase');
 assert.equal(r.receipts[0].quantity,20);
 assert.equal(s.reserve,0);
 const empty=eatAll(r.state,0);
 assert.equal(empty.consumed,20);
 assert.equal(quoteNpcMeal(empty,r.liquidCents,0).available,false);
 assert.throws(()=>meal(empty,r.liquidCents,0),{code:'NPC_FOOD_UNAVAILABLE'});
});

test('partial purchases respect cash and allow smaller additional purchases during a week',()=>{
 let r=meal(createNpcFood(0),'1000',0);
 assert.equal(r.state.reserve,4);assert.equal(r.liquidCents,'120');assert.equal(r.state.weekSpentCents,'880');
 const empty=eatAll(r.state,0);
 assert.equal(quoteNpcMeal(empty,'120',0).available,false);
 r=meal(empty,'10000',120);
 assert.equal(r.state.reserve,16);assert.equal(r.state.weekSpentCents,'4400');
 assert.equal(r.state.purchased,20);assert.equal(r.state.totalSpentCents,'4400');
 assert.equal(r.liquidCents,'6480');
});

test('next calendar week restores purchasing capacity but does not create food or spend money by itself',()=>{
 const full=meal(createNpcFood(0),'10000',0).state;
 const empty=eatAll(full,0);
 assert.equal(quoteNpcMeal(empty,'10000',monday-1).available,false);
 assert.equal(quoteNpcMeal(empty,'10000',monday).quantity,20);
 assert.equal(empty.weekIndex,0);
 assert(validateNpcFood(empty,monday));
 const fresh=meal(empty,'10000',monday);
 assert.equal(fresh.state.weekIndex,1);assert.equal(fresh.state.weekSpentCents,'4400');
 assert.equal(fresh.state.purchased,40);assert.equal(fresh.state.totalSpentCents,'8800');
 const carried=meal(full,'-100',monday);
 assert.equal(carried.state.reserve,20);assert.equal(carried.liquidCents,'-100');assert.deepEqual(carried.receipts,[]);
});

test('aggregate receipt from an institutional transfer changes portions but not cash or purchase spending',()=>{
 const s=createNpcFood(0);
 assert.equal(quoteNpcMeal(s,'-100',0).available,false);
 const donated=receiveNpcFoodAid(s,4,0);
 assert.equal(donated.reserve,4);assert.equal(donated.donated,4);assert.equal(donated.totalSpentCents,'0');
 const r=meal(donated,'-100',0);
 assert.equal(r.liquidCents,'-100');assert.deepEqual(r.receipts,[]);
 const after=consumeNpcMeal(r.state,25);
 assert.equal(after.reserve,3);assert.equal(after.consumed,1);
 assert.throws(()=>receiveNpcFoodAid(after,25,25),{code:'NPC_FOOD_CAPACITY'});
});

test('tampered aggregate counters, overspent budget and future week fail validation',()=>{
 const s=meal(createNpcFood(0),'10000',0).state;
 for(const patch of [{reserve:19},{purchased:19},{donated:1},{consumed:1},{weekSpentCents:'4401'},{weekIndex:1},{totalSpentCents:'4401'}]){
  assert.throws(()=>validateNpcFood({...s,...patch},0));
 }
 assert.deepEqual(JSON.parse(JSON.stringify(s)),s);
});

function actor({cash='1000',minute=480}={}){
 const s=createMinuteGame({profile:'learning',walking:true,minute,week:weekOf('eat')});
 s.moneyCents=cash;s.npcFood=createNpcFood(minute);
 return s;
}
test('real meal purchases at start, consumes at completion and never charges twice',()=>{
 const s=actor(),started=run(s,{type:'activity.start',id:'eat'});
 assert.equal(started.elapsed,0);assert.equal(started.state.moneyCents,'120');
 assert.equal(started.state.npcFood.reserve,4);assert.equal(started.receipts.length,1);
 const half=run(started.state,{type:'advance',minutes:10});
 assert.equal(half.state.npcFood.reserve,4);
 const finished=run(reload(half.state),{type:'advance',minutes:15});
 assert.equal(finished.state.npcFood.reserve,3);
 assert.equal(finished.state.npcFood.consumed,1);assert.equal(finished.state.moneyCents,'120');
 assert.deepEqual(finished.receipts,[]);
 assert(finished.state.needs.satiety>half.state.needs.satiety);
 assert.deepEqual(finished.state,run(started.state,{type:'advance',minutes:25}).state);
});

test('canceling an actual meal preserves purchased stock and later meals consume it even with negative cash',()=>{
 const s=actor(),a=run(s,{type:'activity.start',id:'eat'}).state;
 const half=run(a,{type:'advance',minutes:10}).state;
 const canceled=run(half,{type:'activity.cancel'}).state;
 assert.equal(canceled.npcFood.reserve,4);assert.equal(canceled.npcFood.consumed,0);assert.equal(canceled.moneyCents,'120');
 const debt={...canceled,moneyCents:'-100'};
 const restarted=run(debt,{type:'activity.start',id:'eat'});
 assert.equal(restarted.state.npcFood.reserve,4);assert.deepEqual(restarted.receipts,[]);
 const r=run(restarted.state,{type:'advance',minutes:25});
 assert.equal(r.state.npcFood.reserve,3);assert.equal(r.state.moneyCents,'-100');
});

test('poverty does not stop time or create nutrition without a funded portion',()=>{
 const s=actor({cash:'0'});
 reject(s,{type:'activity.start',id:'eat'},'NPC_FOOD_UNAVAILABLE');
 const r=auto(s,60);
 assert.equal(r.elapsed,60);assert.equal(r.state.npcFood.reserve,0);
 assert.equal(r.state.npcFood.consumed,0);assert.equal(r.state.moneyCents,'0');
 assert.equal(r.activityMinutes.eat,undefined);
 assert(r.state.needs.satiety<s.needs.satiety);
});

function world(minute=480){
 let s=createMinuteGame({profile:'basic',walking:true,food:true,population:true,minute,week:weekOf('rest')});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const [id,n] of Object.entries(s.population.actors)){
  n.week=weekOf(id==='m'||id==='f'?'eat':'sleep');
  n.moneyCents=id==='m'?'1000':id==='f'?'0':'45000';
 }
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 return run(s,{type:'npcFood.enable'}).state;
}
test('world activation changes only NPCs and leaves the detailed player inventory intact',()=>{
 let s=createMinuteGame({profile:'basic',walking:true,food:true,population:true,minute:480});
 const original=structuredClone(s.food);
 s=run(s,{type:'npcFood.enable'}).state;
 assert.deepEqual(s.food,original);assert.equal(s.npcFood,undefined);
 for(const id of activePopulationIds(s.population))assert.deepEqual(npcActor(s,id).npcFood,createNpcFood(480));
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const id of activePopulationIds(s.population))assert.deepEqual(npcActor(s,id).npcFood,createNpcFood(480));
 reject(s,{type:'npcFood.enable'},'NPC_FOOD_ALREADY_ENABLED');
 const broken=structuredClone(s);delete broken.population.actors.m.npcFood;
 assert.throws(()=>reload(broken),{code:'NPC_FOOD_POLICY_MISMATCH'});
});

test('world purchases and meals are identical across detailed and compact NPC representations',()=>{
 const s=world(),l=createHybridPlayerTransactionLab(s,{deferQuietSleep:true,leanOwnedProjection:true,cacheOwnedValidation:true});
 const ids=activePopulationIds(s.population);
 const plan=(lab,lod)=>lab.applyDetailPlan({minute:lab.snapshot().timeline.minute,lod0:['p'],lod1:lod===1?ids:[],lod2:[],lod3:lod===3?ids:[],lod4:[]});
 const facts=snapshot=>Object.fromEntries(ids.map(id=>{const a=npcActor(snapshot,id);return [id,{cash:a.moneyCents,food:a.npcFood,needs:a.needs,timeline:a.timeline}];}));
 const move=(lab,minutes)=>{const r=lab.execute({type:'routine.advance',minutes});assert(r.ok,r.code+': '+r.error);return r;};
 plan(l,3);assert.equal(l.view('m').lod,3);
 let expected=auto(s,15).state;
 move(l,15);assert.deepEqual(facts(l.snapshot()),facts(expected));
 assert.equal(npcActor(expected,'m').npcFood.reserve,4);
 const raw=l.saveCanonical(),restored=loadHybridPlayerTransactionLab(raw,{deferQuietSleep:true,leanOwnedProjection:true,cacheOwnedValidation:true});
 assert.deepEqual(restored.snapshot(),l.snapshot());
 plan(l,1);plan(restored,3);
 expected=auto(expected,45).state;
 move(l,45);move(restored,45);
 assert.deepEqual(facts(l.snapshot()),facts(expected));assert.deepEqual(facts(restored.snapshot()),facts(expected));
 assert.equal(npcActor(expected,'m').npcFood.consumed,1);
 assert.equal(npcActor(expected,'f').npcFood.consumed,0);
 const measured=(before,after,id)=>consumedWithin(intakeCheckpoint(id,npcActor(before,id)),
  intakeCheckpoint(id,npcActor(after,id)));
 const observed=measured(s,expected,'m');
 assert.equal(observed.portions,1);assert.equal(observed.recipePortions,null);
 assert.deepEqual(measured(s,l.snapshot(),'m'),observed);
 assert.deepEqual(measured(s,restored.snapshot(),'m'),observed);
 assert.equal(measured(s,restored.snapshot(),'f').portions,0);
 assert.equal(npcActor(expected,'m').moneyCents,'120');
});

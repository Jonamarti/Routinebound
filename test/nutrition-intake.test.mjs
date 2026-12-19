import test from 'node:test';
import assert from 'node:assert/strict';
import {intakeCheckpoint,consumedWithin} from '../web/debug/nutrition-intake.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createMinuteFood,forecastMinuteFood,planMinuteFood} from '../web/domain/minute-food.mjs';
import {createNpcFood,receiveNpcFoodAid,consumeNpcMeal} from '../web/domain/npc-food.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r.state;};
const check=(s)=>intakeCheckpoint('p',s);
const start=(s,id,opts={})=>run(s,{type:'activity.start',id,...opts});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});

test('missing food model and activation mid-window are explicitly unobserved, not zero',()=>{
 const s=createMinuteGame({profile:'basic'}), a=check(s);
 const b=check({...s,food:createMinuteFood(s.timeline.minute)});
 assert.deepEqual(consumedWithin(a,a),{actorId:'p',from:s.timeline.minute,toInclusive:s.timeline.minute,
  status:'unobserved',portions:null,recipePortions:null});
 assert.equal(consumedWithin(a,b).portions,null);
 assert.equal(consumedWithin(b,b).portions,0);
 assert.throws(()=>check({...s,food:createMinuteFood(s.timeline.minute),npcFood:createNpcFood(s.timeline.minute)}),
  {code:'AMBIGUOUS_INTAKE_MODEL'});
});

test('cooking, serving countdown, cancellation, and restored completion count only the meal actually eaten',()=>{
 let s=createMinuteGame({profile:'basic',food:true,minute:480,place:'food-bank',walking:true});
 s.moneyCents='0';s=run(s,{type:'payroll.monthly.enable'});s=run(s,{type:'foodBank.enable'});
 const opening=check(s);
 s=advance(run(s,{type:'foodBank.collect'}),20);
 s=start(s,'travel',{destination:'home'});s=advance(s,s.timeline.activity.end-s.timeline.minute);
 s=advance(start(s,'domestic.store'),5);s=advance(start(s,'domestic.cook',{quantity:4}),60);
 assert.deepEqual(consumedWithin(opening,check(s)).recipePortions,{rice:0,vegetables:0});
 s=advance(start(s,'eat'),10);s=run(s,{type:'activity.cancel'});
 assert.equal(consumedWithin(opening,check(s)).portions,0);
 const partial=advance(start(s,'eat'),10), saved=loadMinuteGame(JSON.stringify(partial));
 const done=advance(saved,15), after=check(done);
 assert.equal(done.moneyCents,'0');
 assert.deepEqual(consumedWithin(check(partial),after).recipePortions,{rice:1,vegetables:1});
 assert.equal(consumedWithin(after,after).portions,0);
});

test('an expired portion is discarded rather than counting as intake',()=>{
 let food=createMinuteFood(0);
 for(const [id,p,place] of [['domestic.buy',{quantities:{rice:1,vegetables:1}},'work'],
  ['domestic.store',{},'home'],['domestic.cook',{quantity:1},'home']])
  food=planMinuteFood(food,id,p,0,place,'45000').food;
 const before={timeline:{minute:5750},food:forecastMinuteFood(food,0,5750)};
 const after={timeline:{minute:5760},food:forecastMinuteFood(food,0,5760)};
 assert.equal(after.food.homeWaste.meal,1);
 assert.equal(consumedWithin(check(before),check(after)).portions,0);
});

test('aggregate food tracks finished portions, not a fictional ingredient or nutrition split',()=>{
 const actor=(minute,npcFood)=>intakeCheckpoint('m',{timeline:{minute},npcFood});
 const opening=createNpcFood(0), donated=receiveNpcFoodAid(opening,4,0);
 const consumed=consumeNpcMeal(donated,25);
 assert.equal(consumedWithin(actor(0,opening),actor(0,donated)).portions,0);
 const row=consumedWithin(actor(0,donated),actor(25,consumed));
 assert.equal(row.portions,1);assert.equal(row.recipePortions,null);
 assert.throws(()=>consumedWithin(actor(0,consumed),actor(25,opening)),{code:'INVALID_INTAKE_CONTINUITY'});
});

test('two different actors or a backwards clock cannot be paired',()=>{
 const s=createMinuteGame({profile:'basic',food:true}), p=check(s);
 assert.throws(()=>consumedWithin(p,{...p,actorId:'m'}),{code:'INVALID_INTAKE_WINDOW'});
 assert.throws(()=>consumedWithin({...p,minute:p.minute+1},p),{code:'INVALID_INTAKE_WINDOW'});
});

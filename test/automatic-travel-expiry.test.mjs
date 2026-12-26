import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,minuteActivities,minuteDurations,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createMinuteFood,forecastMinuteFood,planMinuteFood,configureMinuteFood,foodQuantity} from '../web/domain/minute-food.mjs';
import {planFoodProvision} from '../web/domain/minute-food-plan.mjs';
const rest=Array.from({length:7},()=>Array(24).fill('rest'));
function fixture(minute=4275,satiety=24,budgetCents='4400'){
 let d=createMinuteFood(0);d=planMinuteFood(d,'domestic.buy',{quantities:{rice:1,vegetables:1}},0,'work','45000').food;d=planMinuteFood(d,'domestic.store',{},0,'home','45000').food;d=forecastMinuteFood(d,0,minute);
 let s=createMinuteGame({profile:'basic',food:true,walking:true,minute,place:'work',week:rest});s.food=configureMinuteFood(d,{mode:'automatic',target:1,budgetCents},minute);s.moneyCents='44780';s.needs.satiety=satiety*6000;return loadMinuteGame(JSON.stringify(s));
}
const plan=s=>planFoodProvision(s,minuteActivities,minuteDurations);
const run=(s,m)=>{let r=executeMinuteCommand(s,{type:'routine.advance',minutes:m});assert(r.ok,r.code);return r;};
test('urgent character already at shop replaces a lot that cannot survive the reachable journey and minimum cook',()=>{let s=fixture(),before=JSON.stringify(s);let p=plan(s);assert.equal(p?.id,'domestic.buy');assert.deepEqual(p.quantities,{rice:0,vegetables:1});assert.equal(JSON.stringify(s),before);const a=run(s,120),b=run(loadMinuteGame(JSON.stringify(run(s,15).state)),105);assert.deepEqual(a.state,b.state);assert.equal(a.state.food.cooked,1);assert.equal(a.state.food.eaten,1);assert.equal(a.state.food.homeWaste.vegetables,1);assert.equal(a.state.food.bought.vegetables,2);assert.equal(a.state.food.bought.rice,1);assert.equal(a.state.moneyCents,'43445');assert.deepEqual(a.receipts.filter(r=>r.reason==='inventory.purchase').map(r=>r.deltaCents),['-135']);});
test('last feasible departure preserves the existing meal ingredients',()=>{let s=fixture(4274);let p=plan(s);assert.equal(p?.id,'travel');assert.equal(p.destination,'home');assert.equal(p.duration,12);});
test('nonurgent departure retains the existing planning behavior',()=>{let p=plan(fixture(4275,40));assert.equal(p?.id,'travel');assert.equal(p.destination,'home');});
test('unaffordable fresh vegetable does not start a pointless voluntary trip',()=>assert.equal(plan(fixture(4275,24,'220')),null));

import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,minuteActivities,minuteDurations,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createMinuteFood,forecastMinuteFood,planMinuteFood,configureMinuteFood,foodQuantity} from '../web/domain/minute-food.mjs';
import {planFoodProvision} from '../web/domain/minute-food-plan.mjs';
const rest=Array.from({length:7},()=>Array(24).fill('rest'));
function fixture(minute=4287,satiety=24,budgetCents='4400'){
 let d=createMinuteFood(0);d=planMinuteFood(d,'domestic.buy',{quantities:{rice:1,vegetables:1}},0,'work','45000').food;d=planMinuteFood(d,'domestic.store',{},0,'home','45000').food;d=forecastMinuteFood(d,0,minute);
 let s=createMinuteGame({profile:'basic',food:true,walking:true,minute,place:'home',week:rest});s.food=configureMinuteFood(d,{mode:'automatic',target:1,budgetCents},minute);s.moneyCents='44780';s.needs.satiety=satiety*6000;return loadMinuteGame(JSON.stringify(s));
}
const plan=s=>planFoodProvision(s,minuteActivities,minuteDurations);
const run=(s,m)=>{let r=executeMinuteCommand(s,{type:'routine.advance',minutes:m});assert(r.ok,r.code);return r;};
test('urgently hungry character does not wait idly for an ingredient already unusable for the smallest batch',()=>{
 let s=fixture(),before=JSON.stringify(s);let p=plan(s);assert.equal(p?.id,'travel');assert.equal(p.destination,'work');assert.equal(JSON.stringify(s),before);
 const a=run(s,120),b=run(loadMinuteGame(JSON.stringify(run(s,15).state)),105);
 assert.deepEqual(a.state,b.state);assert.equal(a.state.food.cooked,1);assert.equal(a.state.food.eaten,1);assert.equal(a.state.food.bought.rice,1);assert.equal(a.state.food.bought.vegetables,2);assert.equal(a.state.food.homeWaste.vegetables,1);
 assert.equal(a.receipts.filter(r=>r.reason==='inventory.purchase').length,1);assert.equal(a.receipts.find(r=>r.reason==='inventory.purchase').deltaCents,'-135');assert.equal(a.state.moneyCents,'43445');
});
test('last feasible minute cooks the existing ingredient without buying a replacement',()=>{let s=fixture(4286);assert.equal(plan(s)?.id,'domestic.cook');let a=run(s,33);assert.equal(a.state.food.cooked,1);assert.equal(a.state.food.bought.vegetables,1);assert.equal(a.state.food.homeWaste.vegetables,0)});
test('nonurgent character and exhausted budget do not start a pointless errand',()=>{assert.equal(plan(fixture(4287,40)),null);assert.equal(plan(fixture(4287,24,'220')),null)});

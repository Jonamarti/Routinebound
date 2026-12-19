import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {foodQuantity} from '../web/domain/minute-food.mjs';
import {planFoodProvision} from '../web/domain/minute-food-plan.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const buy={type:'activity.start',id:'domestic.buy',quantities:{rice:1,vegetables:1}};
function fixture({startMinute=1350,payDay=2,cash='220'}={}){
 let s=createMinuteGame({profile:'basic',food:true,place:'work',minute:startMinute,week:Array.from({length:7},()=>Array(24).fill('rest'))});
 s.moneyCents=cash;
 s=run(s,{type:'payroll.monthly.enable',payDay}).state;
 const shift=run(s,{type:'activity.start',id:'work',duration:80}).state;
 const worked=run(shift,{type:'advance',minutes:80});
 assert.equal(worked.paid,80);
 assert.equal(worked.state.monthlyPayroll.pendingCents,'1200');
 assert.equal(worked.state.moneyCents,cash);
 return worked.state;
}
test('a grocery quote sees the settlement already due before checkout, not a fictional advance',()=>{
 const s=fixture();
 const a=run(s,buy).state;
 const at=run(a,{type:'advance',minutes:10});
 assert.equal(at.state.timeline.minute,1440);
 assert.deepEqual(at.receipts.map(e=>[e.reason,e.deltaCents]),[['payroll.payment','1200'],['daily.housing','-1200']]);
 const resumed=run(loadMinuteGame(JSON.stringify(at.state)),{type:'advance',minutes:10});
 assert.equal(resumed.state.timeline.minute,1450);
 assert.deepEqual(resumed.receipts.map(e=>[e.reason,e.deltaCents]),[['inventory.purchase','-220']]);
 assert.equal(resumed.state.moneyCents,'0');
 assert.equal(foodQuantity(resumed.state.food,'bag'),2);
 assert.deepEqual(resumed.state,run(a,{type:'advance',minutes:20}).state);
});
test('cash must already cover the requested purchase at start and later or absent payroll is not counted',()=>{
 for(const s of [fixture({cash:'219'}),fixture({payDay:3})]){
  const before=structuredClone(s),r=executeMinuteCommand(s,buy);
  assert.equal(r.ok,false);
  assert.equal(r.code,'INSUFFICIENT_FUNDS');
  assert.deepEqual(s,before);
 }
});
test('checkout exactly at payday preserves actual purchase and housing order',()=>{
 const s=fixture({startMinute:1340}),a=run(s,buy).state;
 const result=run(a,{type:'advance',minutes:20});
 assert.equal(result.state.timeline.minute,1440);
 assert.deepEqual(result.receipts.map(e=>[e.reason,e.deltaCents]),[['payroll.payment','1200'],['inventory.purchase','-220'],['daily.housing','-1200']]);
 assert.equal(result.state.moneyCents,'0');
});

test('the automatic planner uses the same quote as the actual purchase command',()=>{
 const s=fixture(),before=structuredClone(s);
 const plan=planFoodProvision(s,minuteActivities,minuteDurations);
 assert.equal(plan?.id,'domestic.buy');
 assert.deepEqual(plan.quantities,buy.quantities);
 assert.deepEqual(s,before);
 assert.equal(run(run(s,buy).state,{type:'advance',minutes:20}).state.moneyCents,'0');
});

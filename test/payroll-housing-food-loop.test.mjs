import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {foodQuantity,preparedPortions} from '../web/domain/minute-food.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const finish=s=>advance(s,s.timeline.activity.end-s.timeline.minute);
const walk=(s,destination)=>finish(start(s,'travel',{destination})).state;
const reload=s=>loadMinuteGame(JSON.stringify(s));
function afterPaidShift(duration){
 let s=createMinuteGame({profile:'basic',food:true,walking:true,place:'work',minute:960});
 s.moneyCents='0'; // Fixture starting balance; subsequent changes are real transactions.
 s=run(s,{type:'payroll.monthly.enable',payDay:2}).state;
 s=run(s,{type:'foodBank.enable'}).state;
 const shift=finish(start(s,'work',{duration}));
 assert.equal(shift.paid,duration);
 assert.equal(shift.state.moneyCents,'0');
 assert.equal(shift.state.monthlyPayroll.pendingCents,String(duration*15));
 assert.deepEqual(shift.receipts,[]);
 return shift.state;
}
function restUntil(s,target){
 while(s.timeline.minute<target){
  const n=Math.min(60,target-s.timeline.minute);
  s=finish(start(s,'rest',{duration:n})).state;
 }
 return s;
}

test('earned but unpaid wages do not prevent a real aid meal; save continuations settle the housing charge and wage once',()=>{
 let s=walk(afterPaidShift(120),'food-bank');
 const begun=run(s,{type:'foodBank.collect'}).state;
 const part=advance(begun,10);
 assert.equal(part.state.foodBank.totalVisits,0);
 assert.equal(foodQuantity(part.state.food,'bag'),0);
 assert.deepEqual(finish(reload(part.state)).state,finish(begun).state);
 const visit=finish(reload(part.state));
 assert.equal(visit.aidReceipts.filter(r=>r.reason==='aid.collection').length,1);
 s=walk(visit.state,'home');
 s=finish(start(s,'domestic.store')).state;
 s=finish(start(s,'domestic.cook',{quantity:4})).state;
 s=finish(start(s,'eat')).state;
 assert.equal(s.food.eaten,1);
 assert.equal(preparedPortions(s.food),3);
 assert.equal(s.moneyCents,'0');
 assert.equal(s.food.weekSpentCents,'0');
 assert.equal(s.monthlyPayroll.pendingCents,'1800');
 s=restUntil(s,1439);
 const resting=start(s,'rest',{duration:2});
 const boundary=advance(reload(resting),1);
 assert.deepEqual(boundary.receipts.map(e=>[e.reason,e.deltaCents]),[['payroll.payment','1800'],['daily.housing','-1200']]);
 assert.equal(boundary.aidReceipts.filter(e=>e.reason==='aid.donation').length,2);
 assert.equal(boundary.state.moneyCents,'600');
 assert.equal(boundary.state.monthlyPayroll.pendingCents,'0');
 const away=finish(reload(boundary.state));
 assert.deepEqual(away.receipts,[]);
 assert.equal(away.aidReceipts,undefined);
 assert.deepEqual(away.state,finish(resting).state);
 assert.equal(away.state.foodBank.totalVisits,1);
 assert.equal(away.state.food.eaten,1);
});

test('with no earlier aid or food, post-housing cash decides the next real visit',()=>{
 for(const [worked,wallet,canCollect] of [[90,'150',true],[120,'600',false]]){
  let s=walk(afterPaidShift(worked),'food-bank');
  assert.equal(executeMinuteCommand(s,{type:'foodBank.collect'}).ok,true);
  s=restUntil(s,1440+480);
  assert.equal(s.moneyCents,wallet);
  assert.equal(s.monthlyPayroll.pendingCents,'0');
  assert.equal(s.foodBank.totalVisits,0);
  assert.equal(foodQuantity(s.food,'bag'),0);
  const attempt=executeMinuteCommand(reload(s),{type:'foodBank.collect'});
  assert.equal(attempt.ok,canCollect);
  if(canCollect){
   assert.equal(finish(attempt.state).state.foodBank.totalVisits,1);
  }else{
   assert.equal(attempt.code,'AID_CAN_AFFORD_FOOD');
   assert.deepEqual(attempt.state,s);
  }
 }
});

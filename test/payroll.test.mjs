import test from 'node:test';
import assert from 'node:assert/strict';
import {settlePaidMinutes,maxMoneyCents} from '../web/domain/economy.mjs';

test('quarter hour at nine euros per hour earns exactly 225 cents',()=>{
 const r=settlePaidMinutes('0',{elapsedMinutes:15,paidMinutes:15});
 assert.equal(r.balance,'225');assert.equal(r.remainder,0);
 assert.equal(r.entries[0].deltaCents,'225');
});
test('compatible conversation does not deduct paid presence or extend time',()=>{
 const r=settlePaidMinutes('0',{elapsedMinutes:480,paidMinutes:480,practiceMinutes:420});
 assert.equal(r.balance,'7200');assert.equal(r.elapsedMinutes,480);
 assert.equal(r.practiceMinutes,420);assert.equal(r.paidMinutes,480);
});
test('unpaid breaks are distinct from practice and elapsed time',()=>{
 const r=settlePaidMinutes('0',{elapsedMinutes:480,paidMinutes:450,practiceMinutes:390});
 assert.equal(r.balance,'6750');assert.equal(r.practiceMinutes,390);
});
test('fractional cents survive slicing and JSON reload',()=>{
 const whole=settlePaidMinutes('0',{elapsedMinutes:60,paidMinutes:60,hourlyRateCents:'901'});
 let balance='0',remainder=0;
 for(let i=0;i<60;i++){
  const r=settlePaidMinutes(balance,{elapsedMinutes:1,paidMinutes:1,hourlyRateCents:'901',remainder});
  ({balance,remainder}=JSON.parse(JSON.stringify(r)));
 }
 assert.equal(balance,whole.balance);assert.equal(remainder,whole.remainder);
});
test('zero paid time never creates income or loses carried fraction',()=>{
 const r=settlePaidMinutes('-100',{elapsedMinutes:10,paidMinutes:0,practiceMinutes:10,remainder:59});
 assert.equal(r.balance,'-100');assert.equal(r.remainder,59);assert.deepEqual(r.entries,[]);
});
test('rejects impossible durations, invalid rates and remainder',()=>{
 for(const patch of [{paidMinutes:11},{practiceMinutes:11},{paidMinutes:-1},{elapsedMinutes:0.5},
 {remainder:60},{remainder:-1},{hourlyRateCents:'-1'},{hourlyRateCents:'1.2'}]){
  assert.throws(()=>settlePaidMinutes('0',{elapsedMinutes:10,paidMinutes:10,...patch}));
 }
});
test('overflow rejects settlement',()=>{
 assert.throws(()=>settlePaidMinutes(maxMoneyCents,{elapsedMinutes:1,paidMinutes:1}),{code:'MONEY_OVERFLOW'});
});
test('paid and practice minutes are independently bounded by real time',()=>{
 const r=settlePaidMinutes('100',{elapsedMinutes:60,paidMinutes:60,practiceMinutes:0});
 assert.equal(r.balance,'1000');assert.equal(r.practiceMinutes,0);
 const training=settlePaidMinutes('100',{elapsedMinutes:60,paidMinutes:0,practiceMinutes:60});
 assert.equal(training.balance,'100');assert.equal(training.practiceMinutes,60);
});

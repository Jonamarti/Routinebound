import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_MINUTE,validMinute,hourToMinute,clockParts,addMinutes,nextBoundary,nextStep} from '../web/domain/clock.mjs';
import {dayIndex} from '../web/domain/routines.mjs';
import {menuWeek} from '../web/domain/menu.mjs';

test('clock epoch and first minute',()=>{
 assert.deepEqual(clockParts(0),{day:0,dayIndex:1,weekIndex:0,hour:0,minute:0,legacyHour:0});
 assert.equal(clockParts(1).minute,1);
});
test('legacy hourly calendar and menu week parity over two years',()=>{
 for(let h=0;h<24*730;h++){
  const p=clockParts(hourToMinute(h));
  assert.equal(p.legacyHour,h);assert.equal(p.dayIndex,dayIndex(h));
  assert.equal(p.weekIndex,menuWeek(h));assert.equal(p.hour,h%24);assert.equal(p.minute,0);
 }
});
test('midnight and Monday rollover are exact',()=>{
 assert.equal(clockParts(1439).hour,23);assert.equal(clockParts(1439).minute,59);
 assert.equal(clockParts(1440).hour,0);assert.equal(clockParts(1440).dayIndex,2);
 assert.equal(clockParts(8639).weekIndex,0);assert.equal(clockParts(8640).weekIndex,1);
 assert.equal(clockParts(8640).dayIndex,0);
});
test('clock rejects invalid timestamps and conversions',()=>{
 for(const bad of [-1,0.5,NaN,Infinity,'60',MAX_MINUTE+1]){
  assert.equal(validMinute(bad),false);assert.throws(()=>clockParts(bad));
 }
 for(const bad of [-1,0.5,NaN,Infinity,'1',100000001])assert.throws(()=>hourToMinute(bad));
 assert.equal(hourToMinute(100000000),MAX_MINUTE);
});
test('advance is monotonic, exact and overflow checked',()=>{
 assert.equal(addMinutes(59,1),60);assert.equal(addMinutes(23,0),23);
 assert.equal(addMinutes(MAX_MINUTE-1,1),MAX_MINUTE);
 assert.throws(()=>addMinutes(MAX_MINUTE,1),{code:'CLOCK_OVERFLOW'});
 for(const bad of [-1,0.1,NaN,Infinity,'1'])assert.throws(()=>addMinutes(0,bad));
});
test('strict aligned boundaries and save horizon',()=>{
 assert.equal(nextBoundary(59,60),60);assert.equal(nextBoundary(60,60),120);
 assert.equal(nextBoundary(1439,1440),1440);
 assert.equal(nextBoundary(MAX_MINUTE,60),null);
 assert.throws(()=>nextBoundary(0,0));assert.throws(()=>nextBoundary(0,1.5));
});
test('step stops at earliest boundary regardless of order',()=>{
 assert.equal(nextStep(58,100,{boundaries:[90,60,62]}),60);
 assert.equal(nextStep(60,100,{boundaries:[60,80]}),60);
 assert.equal(nextStep(58,59),59);assert.equal(nextStep(58,100),63);
 assert.equal(nextStep(58,58),58);
});
test('step rejects stale boundaries, reversed time and invalid limits',()=>{
 assert.throws(()=>nextStep(60,59),{code:'CLOCK_REVERSED'});
 assert.throws(()=>nextStep(60,100,{boundaries:[59]}),{code:'STALE_BOUNDARY'});
 assert.throws(()=>nextStep(60,100,{maxStep:0}));assert.throws(()=>nextStep(60,100,{boundaries:null}));
});
test('weekly stepping reaches same timestamp and crosses each boundary once',()=>{
 const start=1379,end=addMinutes(start,10080);let now=start,days=0,hours=0;
 while(now<end){
  const next=nextStep(now,end,{boundaries:[nextBoundary(now,60),nextBoundary(now,1440)]});
  assert.ok(next>now&&next-now<=5);
  if(next%60===0)hours++;
  if(next%1440===0)days++;
  now=next;
 }
 assert.equal(now,end);assert.equal(hours,168);assert.equal(days,7);
});

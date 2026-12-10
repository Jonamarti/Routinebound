import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticTravelLeg,transportPreference} from '../web/domain/transport-policy.mjs';
import {currentBicyclePosition,bicycleAvailable} from '../web/domain/walking.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {validateMinuteFood,foodQuantity} from '../web/domain/minute-food.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const schedule=(first,next)=>{const w=weekOf('rest');w[1][0]=first;w[1][1]=next;return w;};
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const move=(s,destination,mode='walk')=>{
 const active=start(s,'travel',{destination,mode});return advance(active,active.timeline.activity.end-active.timeline.minute).state;
};
const owned=(options={})=>advance(start(createMinuteGame({profile:'basic',walking:true,place:'work',...options}),'bicycle.buy'),10).state;
const prefer=(s,preference)=>run(s,{type:'mobility.configure',preference}).state;
test('automatic preference defaults without migrating older mobility saves; changes are transactional',()=>{
 const s=owned();assert.equal(transportPreference(s),'auto');
 const old=structuredClone(s);delete old.mobility.preference;
 assert.equal(transportPreference(loadMinuteGame(JSON.stringify(old))),'auto');
 const w=prefer(s,'walk');
 assert.equal(transportPreference(w),'walk');assert.equal(transportPreference(s),'auto');
 assert.equal(w.timeline.minute,s.timeline.minute);assert.equal(w.moneyCents,s.moneyCents);
 assert.deepEqual(w.mobility.bicycle,s.mobility.bicycle);
 assert.deepEqual(loadMinuteGame(JSON.stringify(w)),w);
 for(const preference of ['car',null,7]){
  const r=executeMinuteCommand(w,{type:'mobility.configure',preference});
  assert.equal(r.code,'INVALID_TRANSPORT_PREFERENCE');assert.equal(r.state,w);
 }
 const invalid=structuredClone(s);invalid.mobility.preference='car';assert.throws(()=>loadMinuteGame(JSON.stringify(invalid)));
 const active=start(s,'travel',{destination:'gym',mode:'bike'});
 assert.equal(executeMinuteCommand(active,{type:'mobility.configure',preference:'walk'}).code,'ACTIVITY_BUSY');
 assert.equal(executeMinuteCommand(createMinuteGame(),{type:'mobility.configure',preference:'auto'}).code,'MOBILITY_DISABLED');
});
test('transport quotes are read-only and carry projected bicycle location across future legs',()=>{
 const s=owned(),before=structuredClone(s);
 const leg=automaticTravelLeg(s,'home');
 assert.deepEqual(leg,{destination:'home',mode:'bike',duration:4,meters:960,bicycleAfter:{node:'home'},carAfter:null,fuelMicrolitres:0,fuelCostMicrocents:0,reason:'faster_available_bicycle'});
 const onward=automaticTravelLeg(s,'gym',{from:'home',bicycle:leg.bicycleAfter});
 assert.equal(onward.mode,'bike');assert.equal(onward.duration,6);
 assert.deepEqual(onward.bicycleAfter,{node:'gym'});
 const unavailable=automaticTravelLeg(s,'gym',{from:'home',bicycle:{node:'work'}});
 assert.equal(unavailable.mode,'walk');assert.equal(unavailable.duration,16);
 assert.equal(unavailable.reason,'bicycle_elsewhere');assert.deepEqual(unavailable.bicycleAfter,{node:'work'});
 const noBike=automaticTravelLeg(createMinuteGame({walking:true}),'work');
 assert.equal(noBike.mode,'walk');assert.equal(noBike.reason,'no_bicycle');
 assert.deepEqual(s,before);
});
test('tight arrival window uses bicycle for small savings and preserves a co-located roadside bicycle',()=>{
 const active=start(owned(),'travel',{destination:'gym',mode:'bike'});
 const near=run(advance(active,3).state,{type:'activity.cancel'}).state;
 assert.deepEqual(near.mobility.position,{edge:'work:gym',offset:720});
 const leg=automaticTravelLeg(near,'gym',{maxMinutes:1});
 assert.equal(leg.mode,'bike');assert.equal(leg.duration,1);assert.equal(leg.reason,'deadline');
 assert.equal(automaticTravelLeg(near,'gym').reason,'recover_from_road');
 assert.equal(automaticTravelLeg(prefer(near,'walk'),'gym',{maxMinutes:1}).mode,'walk');
});
test('flexible slot schedules actual cycling departure before paid work',()=>{
 const s=move(owned({week:schedule('rest','work')}),'home','bike');
 assert.equal(s.timeline.minute,14);
 const r=auto(s,106);
 assert.equal(r.state.timeline.minute,120);assert.equal(r.state.place,'work');
 assert.deepEqual(r.activityMinutes,{rest:42,travel:4,work:60});
 assert.deepEqual(r.travelMeters,{walk:0,bike:960,car:0,bus:0});assert.equal(r.paid,60);
 assert.equal(r.state.moneyCents,'33900');assert.deepEqual(currentBicyclePosition(r.state),{node:'work'});
 const departure=r.decisions.find(d=>d.reason==='upcoming_obligation');
 assert.equal(departure.minute,56);assert.equal(departure.mode,'bike');
});
test('unavailable bicycle causes timely walking fallback without retrieving remotely',()=>{
 let s=owned({week:schedule('rest','work')});
 s=move(move(s,'gym','bike'),'home');
 assert.equal(s.timeline.minute,30);assert.equal(bicycleAvailable(s),false);
 const r=auto(s,90);
 assert.deepEqual(r.activityMinutes,{rest:18,travel:12,work:60});
 assert.deepEqual(r.travelMeters,{walk:960,bike:0,car:0,bus:0});assert.equal(r.paid,60);
 assert.equal(r.decisions.find(d=>d.reason==='upcoming_obligation').transportReason,'bicycle_elsewhere');
 assert.deepEqual(currentBicyclePosition(r.state),{node:'gym'});
});
test('planned walking remains a valid choice and leaves the bicycle at its actual location',()=>{
 const s=prefer(move(owned({week:schedule('rest','work')}),'home','bike'),'walk');
 const r=auto(s,106);
 assert.deepEqual(r.activityMinutes,{rest:34,travel:12,work:60});
 assert.deepEqual(r.travelMeters,{walk:960,bike:0,car:0,bus:0});
 assert.equal(r.paid,60);assert.deepEqual(currentBicyclePosition(r.state),{node:'home'});
});
test('automatic provisioning reserves both bicycle legs and reaches home before sleep',()=>{
 const s=move(owned({minute:18,food:true,week:schedule('rest','sleep')}),'home','bike');
 assert.equal(s.timeline.minute,32);
 const r=auto(s,28);
 assert.equal(r.state.timeline.minute,60);assert.equal(r.state.place,'home');
 assert.deepEqual(r.activityMinutes,{travel:8,'domestic.buy':20});
 assert.deepEqual(r.travelMeters,{walk:0,bike:1920,car:0,bus:0});
 assert.equal(foodQuantity(r.state.food,'bag'),28);assert.equal(r.state.moneyCents,'29920');
 assert.deepEqual(currentBicyclePosition(r.state),{node:'home'});
 assert.equal(r.receipts.filter(e=>e.reason==='inventory.purchase').length,1);
 assert.equal(r.decisions.find(d=>d.reason==='upcoming_obligation').minute,56);
 const sleep=auto(r.state,60);assert.deepEqual(sleep.activityMinutes,{sleep:60});
});
test('provisioning defers an errand if the real walking round trip would miss the next obligation',()=>{
 const s=prefer(move(owned({minute:18,food:true,week:schedule('rest','sleep')}),'home','bike'),'walk');
 const r=auto(s,28);
 assert.deepEqual(r.activityMinutes,{rest:28});assert.equal(r.state.place,'home');
 assert.equal(r.state.food.bought.rice,0);assert.equal(r.state.moneyCents,'33000');
 assert.deepEqual(currentBicyclePosition(r.state),{node:'home'});
});
test('optional visit is deferred if it would jeopardize the next paid block',()=>{
 const s=move(owned({minute:41,week:schedule('train','work')}),'home','bike');
 assert.equal(s.timeline.minute,55);
 const r=auto(s,65);
 assert.deepEqual(r.activityMinutes,{rest:1,travel:4,work:60});
 assert.equal(r.decisions[0].reason,'reserved_departure');assert.equal(r.paid,60);
 assert.deepEqual(r.travelMeters,{walk:0,bike:960,car:0,bus:0});
});
test('already scheduled paid time is not cut to travel for a subsequent sleep block',()=>{
 const s=owned({week:schedule('work','sleep')});
 const r=auto(s,50);
 assert.deepEqual(r.activityMinutes,{work:50});assert.equal(r.paid,50);
 assert.equal(r.state.timeline.minute,60);assert.equal(r.state.place,'work');
 const b=auto(r.state,4);
 assert.deepEqual(b.travelMeters,{walk:0,bike:960,car:0,bus:0});assert.equal(b.state.place,'home');
});
test('four weeks of automatic bicycle transport, food and work remain conserved',t=>{
 let s=owned({profile:'learning',food:true});
 let totalBike=0;
 for(let week=0;week<4;week++){
  const before=s;let paid=0,cycled=0,walked=0;
  for(let day=0;day<7;day++){
   const r=auto(s,1440);assert.equal(r.elapsed,1440,r.code);
   paid+=r.paid;cycled+=r.travelMeters.bike;walked+=r.travelMeters.walk;
   assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(s.moneyCents));
   assert.ok(validateMinuteFood(r.state.food,r.state.timeline.minute));
   assert.equal(r.receipts.filter(e=>e.reason==='vehicle.purchase').length,0);
   s=loadMinuteGame(JSON.stringify(r.state));
  }
  totalBike+=cycled;
  const report={week:week+1,paid,cycled,walked,eaten:s.food.eaten-before.food.eaten,health:s.needs.health/6000,balance:s.moneyCents};
  t.diagnostic(JSON.stringify(report));
  assert.equal(paid,1800);assert.ok(cycled>0);assert.ok(report.eaten>=14,JSON.stringify(report));assert.ok(report.health>=50,JSON.stringify(report));
 }
 assert.ok(totalBike>0);assert.equal(s.timeline.minute,40330);
});
test('weekly automatic transport is invariant to daily chunks and save/load',()=>{
 const s=owned({profile:'learning',food:true}),whole=auto(s,10080);
 let current=s,meters={walk:0,bike:0,car:0,bus:0},decisions=[],receipts=[],moves=[];
 for(let i=0;i<7;i++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  meters.walk+=r.travelMeters.walk;meters.bike+=r.travelMeters.bike;meters.car+=r.travelMeters.car;meters.bus+=r.travelMeters.bus;
  decisions.push(...r.decisions);receipts.push(...r.receipts);moves.push(...r.foodMovements);
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(meters,whole.travelMeters);
 assert.deepEqual(decisions,whole.decisions);assert.deepEqual(receipts,whole.receipts);assert.deepEqual(moves,whole.foodMovements);
});

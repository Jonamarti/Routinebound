import test from 'node:test';
import assert from 'node:assert/strict';
import {carRules,carFuelRequired,consumeCarFuel,quoteCarRefuel,validateCarFuel} from '../web/domain/car.mjs';
import {currentCarPosition,carAvailable,currentBicyclePosition,currentWalkingPosition,planTravel,nodePosition,walkingProgress} from '../web/domain/walking.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {validateMinuteFood} from '../web/domain/minute-food.mjs';

const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const finish=s=>advance(s,s.timeline.activity.end-s.timeline.minute);
const move=(s,destination,mode='car')=>start(s,'travel',{destination,mode});
const funded=(options={})=>{const s=createMinuteGame({profile:'basic',walking:true,place:'work',...options});s.moneyCents='300000';return s;};
const owned=(options={})=>finish(start(funded(options),'car.buy')).state;
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);return r;};

test('car graph admits only legal roads and parking destinations; other modes still reach the park',()=>{
 const route=planTravel(nodePosition('home'),'gym','car');
 assert.equal(route.meters,1280);assert.equal(route.duration,4);
 assert.ok(route.segments.every(s=>!s.edge.includes('park')));
 assert.equal(planTravel(nodePosition('home'),'gym','bike').duration,6);
 assert.equal(planTravel(nodePosition('home'),'park','walk').duration,11);
 assert.throws(()=>planTravel(nodePosition('home'),'park','car'),{code:'CAR_PARKING'});
 assert.throws(()=>planTravel(nodePosition('park'),'home','car'),{code:'CAR_ACCESS'});
 assert.throws(()=>planTravel({edge:'home:park',offset:80},'home','car'),{code:'CAR_ACCESS'});
});
test('car must be purchased at the shop with real funds and mobility; no free initial car',()=>{
 const poor=createMinuteGame({profile:'basic',walking:true,place:'work'});
 assert.equal(currentCarPosition(poor),null);assert.equal(carAvailable(poor),false);
 reject(poor,{type:'activity.start',id:'car.buy'},'INSUFFICIENT_FUNDS');
 reject(funded({place:'home'}),{type:'activity.start',id:'car.buy'},'WRONG_LOCATION');
 reject(funded(),{type:'activity.start',id:'travel',destination:'home',mode:'car'},'CAR_UNAVAILABLE');
 reject(funded(),{type:'activity.start',id:'car.buy',duration:1},'INVALID_DURATION');
 reject(funded({walking:false}),{type:'activity.start',id:'car.buy'},'UNKNOWN_ACTIVITY');
});
test('timed car purchase charges once at completion and cancellation grants nothing',()=>{
 const s=funded(),a=advance(start(s,'car.buy'),15);
 assert.equal(a.state.moneyCents,'300000');assert.equal(a.state.mobility.car,undefined);
 const cancelled=run(a.state,{type:'activity.cancel'}).state;
 assert.equal(cancelled.moneyCents,'300000');assert.equal(cancelled.mobility.car,undefined);
 const r=finish(loadMinuteGame(JSON.stringify(a.state)));
 assert.equal(r.state.timeline.minute,30);assert.equal(r.state.moneyCents,'60000');
 assert.equal(r.receipts.length,1);assert.equal(r.receipts[0].reason,'vehicle.purchase');
 assert.equal(r.receipts[0].deltaCents,'-240000');assert.equal(carAvailable(r.state),true);
 assert.equal(r.state.mobility.car.fuelMicrolitres,5_000_000);
 assert.ok(validateCarFuel(r.state.mobility.car));
 reject(r.state,{type:'activity.start',id:'car.buy'},'CAR_ALREADY_OWNED');
});
test('car purchase predicts housing debits before completion but not after the same minute',()=>{
 const late=funded({minute:1420});late.moneyCents=carRules.costCents;
 reject(late,{type:'activity.start',id:'car.buy'},'INSUFFICIENT_FUNDS');
 const exact=funded({minute:1410});exact.moneyCents=carRules.costCents;
 const r=finish(start(exact,'car.buy'));
 assert.equal(r.state.timeline.minute,1440);assert.equal(r.state.moneyCents,'-1200');
 assert.deepEqual(r.receipts.map(e=>e.reason),['vehicle.purchase','daily.housing']);
});
test('car consumes fuel proportional to actual metres, not rounded duration, and parks on arrival',()=>{
 const s=owned(),a=move(s,'gym');
 assert.equal(a.place,null);assert.equal(a.timeline.activity.end,33);
 const first=advance(a,1);
 assert.deepEqual(first.travelMeters,{walk:0,bike:0,car:400,bus:0});
 assert.deepEqual(currentCarPosition(first.state),{edge:'work:gym',offset:400});
 assert.deepEqual(currentWalkingPosition(first.state),currentCarPosition(first.state));
 assert.equal(first.state.mobility.car.fuelMicrolitres,4_970_000);
 reject(first.state,{type:'activity.start',id:'train'},'ACTIVITY_BUSY');
 const end=finish(first.state);
 assert.deepEqual(end.travelMeters,{walk:0,bike:0,car:480,bus:0});
 assert.equal(end.state.mobility.car.fuelMicrolitres,4_934_000);
 assert.equal(end.state.mobility.car.usedMicrolitres,66000);
 assert.equal(end.state.place,'gym');assert.deepEqual(currentCarPosition(end.state),{node:'gym'});
 assert.equal(end.state.moneyCents,'60000');assert.equal(end.receipts.length,0);
});
test('walking away leaves the car parked, and remote refuelling and driving are rejected',()=>{
 const gym=finish(move(owned(),'gym')).state;
 const home=finish(move(gym,'home','walk')).state;
 assert.deepEqual(currentCarPosition(home),{node:'gym'});assert.equal(carAvailable(home),false);
 reject(home,{type:'activity.start',id:'travel',destination:'work',mode:'car'},'CAR_UNAVAILABLE');
 const work=finish(move(home,'work','walk')).state;
 reject(work,{type:'activity.start',id:'car.refuel',litres:10},'CAR_UNAVAILABLE');
 const recovered=finish(move(work,'gym','walk')).state;
 assert.equal(carAvailable(recovered),true);
 assert.equal(recovered.mobility.car.fuelMicrolitres,4_934_000);
});
test('car destination restrictions do not move the car; a legal walking trip still works',()=>{
 const s=owned();
 reject(s,{type:'activity.start',id:'travel',destination:'park',mode:'car'},'CAR_PARKING');
 const park=finish(move(s,'park','walk')).state;
 assert.equal(park.place,'park');assert.deepEqual(currentCarPosition(park),{node:'work'});
 assert.equal(park.mobility.car.usedMicrolitres,0);
});
test('cancellation at a roadside offset preserves fuel and vehicle position',()=>{
 const first=advance(move(owned(),'gym'),1).state;
 const stop=run(first,{type:'activity.cancel'}).state;
 assert.equal(stop.place,null);assert.equal(stop.timeline.minute,31);
 assert.deepEqual(stop.mobility.car.position,{edge:'work:gym',offset:400});
 assert.equal(stop.mobility.car.usedMicrolitres,30000);assert.equal(carAvailable(stop),true);
 const end=finish(move(loadMinuteGame(JSON.stringify(stop)),'work'));
 assert.deepEqual(end.travelMeters,{walk:0,bike:0,car:400,bus:0});
 assert.equal(end.state.timeline.minute,32);assert.equal(end.state.mobility.car.usedMicrolitres,60000);
 assert.deepEqual(currentCarPosition(end.state),{node:'work'});
});
test('redirect from physical position retains car and fuel, and invalid redirects roll back',()=>{
 const s=advance(move(owned(),'gym'),1).state;
 reject(s,{type:'travel.redirect',destination:'park'},'CAR_PARKING');
 const a=run(s,{type:'travel.redirect',destination:'school'});
 assert.equal(a.elapsed,0);assert.equal(a.state.timeline.activity.route.mode,'car');
 assert.deepEqual(a.state.timeline.activity.route.origin,{edge:'work:gym',offset:400});
 assert.equal(a.state.timeline.activity.route.meters,1040);
 assert.equal(a.state.mobility.car.usedMicrolitres,30000);
 const end=finish(a.state);
 assert.equal(end.state.place,'school');assert.equal(end.state.mobility.car.usedMicrolitres,108000);
 assert.equal(end.travelMeters.car,1040);assert.deepEqual(currentCarPosition(end.state),{node:'school'});
});
test('insufficient fuel rejects a full trip and a redirect that exceeds the remaining tank',()=>{
 const s=owned();s.mobility.car=consumeCarFuel(s.mobility.car,65786);
 assert.equal(s.mobility.car.fuelMicrolitres,66050);
 reject(s,{type:'activity.start',id:'travel',destination:'home',mode:'car'},'INSUFFICIENT_FUEL');
 const a=advance(move(s,'gym'),1).state;
 reject(a,{type:'travel.redirect',destination:'school'},'INSUFFICIENT_FUEL');
 const end=finish(a);
 assert.equal(end.state.mobility.car.fuelMicrolitres,50);
 assert.equal(end.state.place,'gym');
 reject(end.state,{type:'activity.start',id:'travel',destination:'work',mode:'car'},'INSUFFICIENT_FUEL');
});
test('refuel requires co-location and station, quotes actual litres and costs, and charges only at completion',()=>{
 const s=owned();
 reject(s,{type:'activity.start',id:'car.refuel',litres:36},'FUEL_TANK_CAPACITY');
 reject(s,{type:'activity.start',id:'car.refuel',litres:1.5},'INVALID_FUEL_QUANTITY');
 reject(s,{type:'activity.start',id:'car.refuel',litres:0},'INVALID_FUEL_QUANTITY');
 const q=quoteCarRefuel(s.mobility.car,10);
 assert.equal(q.costCents,'1600');assert.equal(q.car.fuelMicrolitres,15_000_000);
 assert.equal(s.mobility.car.fuelMicrolitres,5_000_000);
 const a=advance(start(s,'car.refuel',{litres:10}),2);
 assert.equal(a.state.moneyCents,'60000');assert.equal(a.state.mobility.car.fuelMicrolitres,5_000_000);
 const cancel=run(a.state,{type:'activity.cancel'});
 assert.equal(cancel.state.moneyCents,'60000');assert.equal(cancel.state.mobility.car.fuelMicrolitres,5_000_000);
 const r=finish(loadMinuteGame(JSON.stringify(a.state)));
 assert.equal(r.state.timeline.minute,35);assert.equal(r.state.moneyCents,'58400');
 assert.equal(r.state.mobility.car.purchasedMicrolitres,10_000_000);
 assert.equal(r.state.mobility.car.fuelMicrolitres,15_000_000);
 assert.equal(r.receipts.length,1);assert.equal(r.receipts[0].reason,'vehicle.fuel');
 assert.equal(r.receipts[0].deltaCents,'-1600');
 const away=finish(move(r.state,'gym')).state;
 reject(away,{type:'activity.start',id:'car.refuel',litres:1},'WRONG_LOCATION');
});
test('refuelling predicts housing before completion and permits exact-boundary settlement',()=>{
 const late=owned({minute:1408});late.moneyCents='160';
 reject(late,{type:'activity.start',id:'car.refuel',litres:1},'INSUFFICIENT_FUNDS');
 const exact=owned({minute:1405});exact.moneyCents='160';
 const r=finish(start(exact,'car.refuel',{litres:1}));
 assert.equal(r.state.timeline.minute,1440);assert.equal(r.state.moneyCents,'-1200');
 assert.deepEqual(r.receipts.map(e=>e.reason),['vehicle.fuel','daily.housing']);
 assert.equal(r.state.mobility.car.fuelMicrolitres,6_000_000);
});
test('drive across midnight, incremental advance and save reload are identical',()=>{
 const s=owned({minute:1408}),a=move(s,'gym'),whole=finish(a);
 let state=a,receipts=[],meters=0;
 for(let i=0;i<3;i++){const r=advance(state,1);state=loadMinuteGame(JSON.stringify(r.state));receipts.push(...r.receipts);meters+=r.travelMeters.car;}
 assert.deepEqual(state,whole.state);assert.deepEqual(receipts,whole.receipts);
 assert.equal(meters,880);assert.equal(state.timeline.minute,1441);assert.equal(state.moneyCents,'58800');
 assert.equal(state.mobility.car.usedMicrolitres,carFuelRequired(meters));
});
test('tampered car fuel, ownership, access and refuel state cannot be loaded',()=>{
 const a=move(owned(),'gym');
 for(const change of [
  s=>delete s.mobility.car,
  s=>s.mobility.car.fuelMicrolitres++,
  s=>s.mobility.car.usedMicrolitres=1,
  s=>s.mobility.car.position={node:'park'},
  s=>s.mobility.car.position={node:'gym'},
  s=>s.timeline.activity.route.duration++,
  s=>s.mobility.car=consumeCarFuel(s.mobility.car,66666)
 ]){
  const copy=structuredClone(a);change(copy);
  assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 const r=start(owned(),'car.refuel',{litres:1});r.timeline.activity.fuelLitres=40;
 assert.throws(()=>loadMinuteGame(JSON.stringify(r)));
});
test('car and bicycle are separate property and automatic routine cannot use a remote car',()=>{
 const s=finish(start(owned(),'bicycle.buy')).state;
 const gym=finish(move(s,'gym')).state;
 assert.deepEqual(currentBicyclePosition(gym),{node:'work'});assert.deepEqual(currentCarPosition(gym),{node:'gym'});
 const home=finish(move(gym,'home','walk')).state;
 assert.deepEqual(currentCarPosition(home),{node:'gym'});assert.deepEqual(currentBicyclePosition(home),{node:'work'});
 const w=Array.from({length:7},()=>Array(24).fill('work'));home.week=w;
 const r=run(home,{type:'routine.advance',minutes:60});
 assert.equal(r.travelMeters.car,0);assert.equal(r.travelMeters.walk,960);
 assert.deepEqual(currentCarPosition(r.state),{node:'gym'});assert.equal(r.state.place,'work');
});
test('one week with automatic food and explicit pedestrian preference preserves parked car fuel',t=>{
 const initial=finish(move(owned({profile:'learning',food:true}),'home')).state;
 const s=run(initial,{type:'mobility.configure',preference:'walk'}).state;
 const fuel=s.mobility.car.fuelMicrolitres;
 const r=run(s,{type:'routine.advance',minutes:10080});
 assert.equal(r.elapsed,10080);assert.equal(r.paid,1800);assert.equal(r.travelMeters.car,0);
 assert.equal(r.state.mobility.car.fuelMicrolitres,fuel);assert.deepEqual(currentCarPosition(r.state),{node:'home'});
 assert.ok(validateMinuteFood(r.state.food,r.state.timeline.minute));assert.ok(r.state.food.eaten>=14);
 assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(s.moneyCents));
 t.diagnostic(JSON.stringify({paid:r.paid,eaten:r.state.food.eaten,health:r.state.needs.health/6000,carFuelMicrolitres:fuel,money:r.state.moneyCents}));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {busRules,busDirection,nextBusService} from '../web/domain/bus-service.mjs';
import {planBusTravel,nodePosition,walkingProgress,walkingRouteGeometry,currentWalkingPosition,canCancelTravel,currentCarPosition,currentBicyclePosition} from '../web/domain/walking.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {validateMinuteFood} from '../web/domain/minute-food.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const game=(options={})=>createMinuteGame({profile:'basic',walking:true,minute:350,week:weekOf('rest'),...options});
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const board=(s,destination)=>start(s,'travel',{destination,mode:'bus'});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const finish=s=>advance(s,s.timeline.activity.end-s.timeline.minute);
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const fares=r=>r.receipts.filter(e=>e.reason==='transport.fare');

test('L1 timetable includes correct directional departures, dwell and stops',()=>{
 assert.deepEqual(busDirection(),[
  {node:'home',arrival:0,departure:0},{node:'work',arrival:3,departure:4},
  {node:'school',arrival:6,departure:7},{node:'gym',arrival:9,departure:null}
 ]);
 assert.deepEqual(busDirection(true),[
  {node:'gym',arrival:0,departure:0},{node:'school',arrival:2,departure:3},
  {node:'work',arrival:5,departure:6},{node:'home',arrival:9,departure:null}
 ]);
 const trip=nextBusService('work','gym',363);
 assert.equal(trip.boardMinute,364);assert.equal(trip.alightMinute,369);assert.equal(trip.waitMinutes,1);
 assert.deepEqual(trip.hops,[{from:'work',to:'school',depart:364,arrive:366},{from:'school',to:'gym',depart:367,arrive:369}]);
 const reverse=nextBusService('school','home',368);
 assert.equal(reverse.boardMinute,373);assert.equal(reverse.alightMinute,379);assert.equal(reverse.direction,'reverse');
 assert.equal(busRules.fareCents,'150');
});
test('service is deterministic by day, catches exact departures and never waits overnight',()=>{
 assert.equal(nextBusService('home','gym',360).waitMinutes,0);
 assert.equal(nextBusService('home','gym',361).boardMinute,380);
 assert.equal(nextBusService('home','gym',330).waitMinutes,30);
 assert.throws(()=>nextBusService('home','gym',329),{code:'BUS_NO_SERVICE'});
 assert.equal(nextBusService('home','gym',1360).alightMinute,1369);
 assert.throws(()=>nextBusService('home','gym',1361),{code:'BUS_NO_SERVICE'});
 assert.equal(nextBusService('gym','home',1370).alightMinute,1379);
 assert.throws(()=>nextBusService('gym','home',1371),{code:'BUS_NO_SERVICE'});
 assert.equal(nextBusService('home','gym',1440+350).boardMinute,1800);
 assert.throws(()=>nextBusService('park','home',360),{code:'BUS_NO_CONNECTION'});
});
test('direct journey has real wait, stops and geometric progress with no movement during dwell',()=>{
 const route=planBusTravel(nodePosition('home'),'gym',350);
 assert.equal(route.duration,19);assert.equal(route.boardMinute,360);assert.equal(route.arrivalMinute,369);
 assert.equal(route.waitMinutes,10);assert.equal(route.rideMinutes,9);assert.equal(route.walkMinutes,0);
 assert.equal(route.meters,2240);assert.deepEqual(route.legs.map(l=>[l.kind,l.minutes]),[['wait',10],['ride',3],['dwell',1],['ride',2],['dwell',1],['ride',2]]);
 assert.deepEqual(walkingProgress(route,9).position,{node:'home'});
 assert.equal(walkingProgress(route,9).phase,'wait');
 assert.deepEqual(walkingProgress(route,11).position,{edge:'home:work',offset:320});
 assert.deepEqual(walkingProgress(route,13).position,{node:'work'});
 assert.equal(walkingProgress(route,13).phase,'dwell');
 assert.equal(walkingProgress(route,14).travelledMeters,960);
 assert.deepEqual(walkingProgress(route,16).position,{node:'school'});
 assert.deepEqual(walkingProgress(route,19).position,{node:'gym'});
 assert.equal(walkingProgress(route,19).busMeters,2240);
 assert.deepEqual(walkingRouteGeometry(route,13).current,{x:72,y:25});
});
test('park has real access/egress walking links and no artificial ride to the same stop',()=>{
 const out=planBusTravel(nodePosition('home'),'park',350);
 assert.equal(out.alightStop,'school');assert.equal(out.alightMinute,366);
 assert.equal(out.arrivalMinute,374);assert.equal(out.walkMinutes,8);assert.equal(out.rideMinutes,6);
 assert.equal(out.meters,2240);
 assert.equal(walkingProgress(out,16).phase,'walk');
 assert.deepEqual(walkingProgress(out,16).position,{node:'school'});
 assert.deepEqual(walkingProgress(out,20).position,{edge:'park:school',offset:320});
 assert.deepEqual(walkingProgress(out,24).position,{node:'park'});
 const back=planBusTravel(nodePosition('park'),'home',360);
 assert.equal(back.boardStop,'school');assert.equal(back.boardMinute,373);assert.equal(back.waitMinutes,5);
 assert.equal(back.arrivalMinute,379);assert.equal(back.walkMinutes,8);
 assert.throws(()=>planBusTravel(nodePosition('park'),'school',360),{code:'BUS_NO_CONNECTION'});
});
test('a bus journey needs sufficient actual fare and mobility; timetable failure is atomic',()=>{
 const s=game();s.moneyCents='149';
 reject(s,{type:'activity.start',id:'travel',destination:'gym',mode:'bus'},'INSUFFICIENT_FUNDS');
 reject(game({minute:0}),{type:'activity.start',id:'travel',destination:'gym',mode:'bus'},'BUS_NO_SERVICE');
 reject(game({walking:false}),{type:'activity.start',id:'travel',destination:'gym',mode:'bus'},'MOBILITY_DISABLED');
 reject(game(),{type:'activity.start',id:'travel',destination:'gym',mode:'bus',duration:1},'INVALID_DURATION');
 reject(game({place:'park'}),{type:'activity.start',id:'travel',destination:'school',mode:'bus'},'BUS_NO_CONNECTION');
});
test('waiting and cancellation before boarding cost nothing, including exact departure boundary',()=>{
 const s=game(),a=board(s,'gym');
 assert.equal(a.place,null);assert.equal(a.moneyCents,'45000');assert.equal(a.timeline.activity.transitFarePaid,false);
 const wait=advance(a,10);
 assert.deepEqual(wait.transitMinutes,{walk:0,wait:10,ride:0});
 assert.deepEqual(wait.travelMeters,{walk:0,bike:0,car:0,bus:0});
 assert.equal(wait.state.timeline.minute,360);assert.equal(wait.state.moneyCents,'45000');
 assert.equal(fares(wait).length,0);assert.equal(canCancelTravel(wait.state),true);
 assert.equal(wait.state.timeline.activity.transitFarePaid,false);
 const cancelled=run(loadMinuteGame(JSON.stringify(wait.state)),{type:'activity.cancel'}).state;
 assert.equal(cancelled.place,'home');assert.equal(cancelled.timeline.minute,360);assert.equal(cancelled.moneyCents,'45000');
});
test('boarding charges the fare exactly once; a rider cannot exit between stops',()=>{
 const waiting=advance(board(game(),'gym'),10).state;
 const first=advance(waiting,1);
 assert.equal(first.state.moneyCents,'44850');assert.equal(first.state.timeline.activity.transitFarePaid,true);
 assert.deepEqual(first.travelMeters,{walk:0,bike:0,car:0,bus:320});
 assert.equal(first.transitMinutes.ride,1);
 assert.deepEqual(currentWalkingPosition(first.state),{edge:'home:work',offset:320});
 assert.equal(fares(first).length,1);assert.equal(fares(first)[0].deltaCents,'-150');assert.equal(fares(first)[0].target,'L1');
 assert.equal(canCancelTravel(first.state),false);
 reject(first.state,{type:'activity.cancel'},'BUS_IN_MOTION');
 reject(first.state,{type:'travel.redirect',destination:'home'},'BUS_REDIRECT');
 const stop=advance(loadMinuteGame(JSON.stringify(first.state)),2);
 assert.equal(fares(stop).length,0);assert.equal(canCancelTravel(stop.state),true);
 const end=run(stop.state,{type:'activity.cancel'}).state;
 assert.equal(end.place,'work');assert.equal(end.moneyCents,'44850');assert.equal(end.timeline.minute,363);
 assert.deepEqual(end.mobility.position,{node:'work'});
});
test('full mixed journey counts walking, waiting, onboard minutes and real metres; one fare',()=>{
 const r=finish(board(game(),'park'));
 assert.equal(r.state.timeline.minute,374);assert.equal(r.state.place,'park');assert.equal(r.elapsed,24);
 assert.deepEqual(r.travelMeters,{walk:640,bike:0,car:0,bus:1600});
 assert.deepEqual(r.transitMinutes,{walk:8,wait:10,ride:6});
 assert.deepEqual(r.activityMinutes,{travel:24});assert.equal(r.paid,0);
 assert.equal(r.state.moneyCents,'44850');assert.equal(fares(r).length,1);
 assert.deepEqual(r.state.mobility.position,{node:'park'});
});
test('pedestrian connection can be cancelled at its exact roadside position with no ticket',()=>{
 const s=board(game({minute:360,place:'park'}),'home'),r=advance(s,5);
 assert.deepEqual(r.travelMeters,{walk:400,bike:0,car:0,bus:0});
 assert.deepEqual(r.transitMinutes,{walk:5,wait:0,ride:0});
 assert.equal(r.state.timeline.activity.transitFarePaid,false);assert.equal(fares(r).length,0);
 const stop=run(r.state,{type:'activity.cancel'}).state;
 assert.equal(stop.place,null);assert.deepEqual(stop.mobility.position,{edge:'park:school',offset:400});
 assert.equal(stop.moneyCents,'45000');assert.equal(stop.timeline.minute,365);
 const back=planBusTravel(stop.mobility.position,'home',365);
 assert.equal(back.boardStop,'school');assert.equal(back.boardMinute,373);assert.equal(back.walkMinutes,3);
});
test('incremental advance and reload before and after boarding match whole bus trip',()=>{
 const s=board(game({food:true}),'park'),whole=finish(s);
 let current=s,receipts=[],meters={walk:0,bike:0,car:0,bus:0},minutes={walk:0,wait:0,ride:0};
 for(let i=0;i<24;i++){
  const r=advance(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  receipts.push(...r.receipts);for(const k of Object.keys(meters))meters[k]+=r.travelMeters[k];
  for(const k of Object.keys(minutes))minutes[k]+=r.transitMinutes[k];
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(receipts,whole.receipts);
 assert.deepEqual(meters,whole.travelMeters);assert.deepEqual(minutes,whole.transitMinutes);
 assert.ok(validateMinuteFood(current.food,current.timeline.minute));
});
test('a modified schedule, geometry, price or boarding flag cannot be loaded as a valid trip',()=>{
 const a=board(game(),'gym');
 for(const change of [
  x=>x.timeline.activity.route.boardMinute++,
  x=>x.timeline.activity.route.fareCents='0',
  x=>x.timeline.activity.route.legs[0].minutes++,
  x=>x.timeline.activity.route.segments[0].meters=80,
  x=>x.timeline.activity.transitFarePaid=true,
  x=>x.timeline.activity.route.startMinute++,
  x=>x.timeline.activity.route.line='L2'
 ]){
  const copy=structuredClone(a);change(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 const paid=advance(a,11).state;paid.timeline.activity.transitFarePaid=false;
 assert.throws(()=>loadMinuteGame(JSON.stringify(paid)));
});
test('public transit never moves or consumes fuel from parked personal vehicles',()=>{
 let s=game({minute:300,place:'work'});s.moneyCents='300000';
 s=finish(start(s,'car.buy')).state;s=finish(start(s,'bicycle.buy')).state;
 assert.equal(s.timeline.minute,340);
 const car=structuredClone(s.mobility.car),bike=structuredClone(s.mobility.bicycle);
 const r=finish(board(s,'gym'));
 assert.equal(r.state.timeline.minute,369);assert.equal(r.state.place,'gym');
 assert.deepEqual(r.state.mobility.car,car);assert.deepEqual(r.state.mobility.bicycle,bike);
 assert.deepEqual(currentCarPosition(r.state),{node:'work'});assert.deepEqual(currentBicyclePosition(r.state),{node:'work'});
 assert.equal(r.state.moneyCents,'47850');assert.equal(r.travelMeters.car,0);assert.equal(r.travelMeters.bike,0);
});
test('manual bus trip uses the same routine clock and wages only start after arrival',()=>{
 const w=weekOf('rest');w[1][6]='work';
 const s=board(game({week:w}),'work');
 const r=run(s,{type:'routine.advance',minutes:70});
 assert.equal(r.state.timeline.minute,420);assert.equal(r.state.place,'work');
 assert.deepEqual(r.activityMinutes,{travel:13,work:57});assert.equal(r.paid,57);
 assert.equal(r.state.moneyCents,'45705');assert.equal(fares(r).length,1);
 assert.deepEqual(r.transitMinutes,{walk:0,wait:10,ride:3});
});
test('normal automatic week remains unchanged until bus choice is explicitly enabled in future',()=>{
 const s=createMinuteGame({profile:'learning',walking:true,food:true});
 const r=run(s,{type:'routine.advance',minutes:10080});
 assert.equal(r.elapsed,10080);assert.equal(r.paid,1800);assert.equal(r.travelMeters.bus,0);
 assert.equal(fares(r).length,0);assert.equal(r.state.food.eaten,16);
 assert.ok(validateMinuteFood(r.state.food,r.state.timeline.minute));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {bicycleRules,bicycleMetersPerMinute,bicycleAvailable,currentBicyclePosition,currentWalkingPosition,planTravel,planWalking,nodePosition,walkingProgress,walkingRouteGeometry} from '../web/domain/walking.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const move=(s,destination,mode='walk')=>start(s,'travel',{destination,mode});
const owned=(options={})=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work',...options});
 return advance(start(s,'bicycle.buy'),bicycleRules.purchaseMinutes).state;
};
test('bicycle route takes rounded-up minutes without adding imaginary distance',()=>{
 const route=planTravel(nodePosition('work'),'gym','bike');
 assert.equal(bicycleMetersPerMinute,240);assert.equal(route.meters,880);assert.equal(route.duration,4);
 assert.equal(planWalking(nodePosition('work'),'gym').duration,11);
 assert.equal(walkingProgress(route,3).travelledMeters,720);
 assert.equal(walkingProgress(route,3).remainingMeters,160);
 assert.deepEqual(walkingProgress(route,4).position,{node:'gym'});
 assert.equal(walkingProgress(route,4).travelledMeters,880);
 assert.deepEqual(walkingRouteGeometry(route,4).remaining,[{x:72,y:72}]);
 assert.throws(()=>planTravel(nodePosition('work'),'gym','plane'),{code:'INVALID_TRAVEL_MODE'});
});
test('bicycle ownership requires actual purchase at the commerce location',()=>{
 const s=createMinuteGame({profile:'basic',walking:true});
 assert.equal(currentBicyclePosition(s),null);assert.equal(bicycleAvailable(s),false);
 const remote=executeMinuteCommand(s,{type:'activity.start',id:'bicycle.buy'});
 assert.equal(remote.code,'WRONG_LOCATION');assert.equal(remote.state,s);
 const absent=executeMinuteCommand(s,{type:'activity.start',id:'travel',destination:'work',mode:'bike'});
 assert.equal(absent.code,'BICYCLE_UNAVAILABLE');assert.equal(absent.state,s);
 const legacy=createMinuteGame({place:'work'});
 assert.equal(executeMinuteCommand(legacy,{type:'activity.start',id:'travel',destination:'home',mode:'bike'}).code,'MOBILITY_DISABLED');
 assert.equal(executeMinuteCommand(legacy,{type:'activity.start',id:'bicycle.buy'}).ok,false);
});
test('purchase is timed, paid once and creates one bicycle only at completion',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});
 const a=advance(start(s,'bicycle.buy'),5);
 assert.equal(a.state.moneyCents,'45000');assert.equal(currentBicyclePosition(a.state),null);
 assert.deepEqual(run(a.state,{type:'activity.cancel'}).state.mobility,s.mobility);
 const b=advance(loadMinuteGame(JSON.stringify(a.state)),5);
 assert.equal(b.state.timeline.minute,10);assert.equal(b.state.moneyCents,'33000');
 assert.deepEqual(currentBicyclePosition(b.state),{node:'work'});
 assert.equal(b.receipts.length,1);assert.equal(b.receipts[0].reason,'vehicle.purchase');
 assert.equal(b.receipts[0].deltaCents,'-12000');
 assert.equal(bicycleAvailable(b.state),true);
 assert.equal(executeMinuteCommand(b.state,{type:'activity.start',id:'bicycle.buy'}).code,'BICYCLE_ALREADY_OWNED');
 assert.equal(executeMinuteCommand(b.state,{type:'advance',minutes:1}).ok,false);
});
test('insufficient funds and incorrect purchase duration reject atomically',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work'});
 assert.equal(executeMinuteCommand(s,{type:'activity.start',id:'bicycle.buy',duration:1}).code,'INVALID_DURATION');
 s.moneyCents='11999';
 const r=executeMinuteCommand(s,{type:'activity.start',id:'bicycle.buy'});
 assert.equal(r.code,'INSUFFICIENT_FUNDS');assert.equal(r.state,s);
 assert.equal(currentBicyclePosition(r.state),null);
});
test('bike ride moves player and bicycle together, then parks at the destination',()=>{
 const s=owned(),a=move(s,'gym','bike');
 assert.equal(a.place,null);assert.equal(a.timeline.activity.end,14);
 const b=advance(a,2);
 assert.deepEqual(currentBicyclePosition(b.state),{edge:'work:gym',offset:480});
 assert.deepEqual(currentWalkingPosition(b.state),currentBicyclePosition(b.state));
 assert.deepEqual(b.travelMeters,{walk:0,bike:480,car:0,bus:0});assert.equal(b.paid,0);
 assert.equal(executeMinuteCommand(b.state,{type:'activity.start',id:'train'}).code,'ACTIVITY_BUSY');
 const c=advance(b.state,2);
 assert.equal(c.state.place,'gym');assert.deepEqual(c.travelMeters,{walk:0,bike:400,car:0,bus:0});
 assert.deepEqual(currentBicyclePosition(c.state),{node:'gym'});
 assert.equal(c.state.moneyCents,'33000');assert.equal(c.state.timeline.activity,null);
});
test('walking away leaves the bike parked and another ride requires retrieval',()=>{
 const gym=advance(move(owned(),'gym','bike'),4).state;
 const home=advance(move(gym,'home'),16).state;
 assert.deepEqual(currentBicyclePosition(home),{node:'gym'});
 assert.equal(bicycleAvailable(home),false);
 const rejected=executeMinuteCommand(home,{type:'activity.start',id:'travel',destination:'work',mode:'bike'});
 assert.equal(rejected.code,'BICYCLE_UNAVAILABLE');assert.equal(rejected.state,home);
 const recovered=advance(move(home,'gym'),16).state;
 assert.equal(bicycleAvailable(recovered),true);
 const school=advance(move(recovered,'school','bike'),3);
 assert.deepEqual(school.travelMeters,{walk:0,bike:640,car:0,bus:0});
 assert.deepEqual(currentBicyclePosition(school.state),{node:'school'});
});
test('roadside cancellation parks the bike at the exact offset and walking never drags it',()=>{
 const active=advance(move(owned(),'gym','bike'),2).state;
 const stop=run(active,{type:'activity.cancel'}).state;
 assert.equal(stop.place,null);assert.equal(stop.timeline.minute,12);
 assert.deepEqual(stop.mobility.position,{edge:'work:gym',offset:480});
 assert.deepEqual(currentBicyclePosition(stop),stop.mobility.position);
 assert.equal(bicycleAvailable(stop),true);
 const back=advance(move(stop,'work'),6).state;
 assert.deepEqual(currentBicyclePosition(back),{edge:'work:gym',offset:480});
 assert.equal(bicycleAvailable(back),false);
 // Recover at the same physical point by walking there and stopping.
 const approaching=advance(move(back,'gym'),6).state;
 const recovered=run(approaching,{type:'activity.cancel'}).state;
 assert.equal(bicycleAvailable(recovered),true);
 const done=advance(move(recovered,'gym','bike'),2);
 assert.deepEqual(done.travelMeters,{walk:0,bike:400,car:0,bus:0});
 assert.equal(done.state.place,'gym');
});
test('redirect retains transport mode and starts from the actual bike position',()=>{
 const active=advance(move(owned(),'gym','bike'),2).state;
 const r=run(active,{type:'travel.redirect',destination:'school'});
 const route=r.state.timeline.activity.route;
 assert.equal(r.elapsed,0);assert.equal(route.mode,'bike');
 assert.deepEqual(route.origin,{edge:'work:gym',offset:480});
 assert.equal(route.meters,1040);assert.equal(route.duration,5);
 assert.equal(r.state.timeline.activity.end,17);
 const end=advance(r.state,5);
 assert.equal(end.state.place,'school');assert.deepEqual(currentBicyclePosition(end.state),{node:'school'});
 assert.equal(end.travelMeters.bike,1040);
 const invalid=executeMinuteCommand(active,{type:'travel.redirect',destination:'missing'});
 assert.equal(invalid.ok,false);assert.equal(invalid.state,active);
});
test('cycling across midnight reconciles real distance, time, expenses and save continuation',()=>{
 const s=owned({minute:1428}),a=move(s,'gym','bike');
 const whole=advance(a,4);
 let current=a,receipts=[],meters=0;
 for(let i=0;i<4;i++){
  const r=advance(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  receipts.push(...r.receipts);meters+=r.travelMeters.bike;
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(receipts,whole.receipts);
 assert.equal(meters,880);assert.equal(whole.travelMeters.bike,880);
 assert.equal(current.timeline.minute,1442);assert.equal(current.moneyCents,'31800');
 assert.equal(receipts.filter(x=>x.reason==='daily.housing').length,1);
});
test('save validation rejects bike route without property or with wrong parked origin',()=>{
 const a=move(owned(),'gym','bike');
 for(const change of [s=>delete s.mobility.bicycle,s=>s.mobility.bicycle.position={node:'gym'},s=>s.timeline.activity.route.mode='car',s=>s.timeline.activity.route.duration++ ]){
  const copy=structuredClone(a);change(copy);
  assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.throws(()=>loadMinuteGame(JSON.stringify({...a,mobility:{...a.mobility,bicycle:{position:{edge:'work:gym',offset:1}}}})));
});
test('explicit walking preference keeps routines pedestrian even with bicycle available',()=>{
 const s=run(owned({week:weekOf('sleep')}),{type:'mobility.configure',preference:'walk'}).state;
 const r=run(s,{type:'routine.advance',minutes:50});
 assert.deepEqual(r.activityMinutes,{travel:12,sleep:38});
 assert.deepEqual(r.travelMeters,{walk:960,bike:0,car:0,bus:0});
 assert.equal(r.state.place,'home');assert.deepEqual(currentBicyclePosition(r.state),{node:'work'});
 assert.equal(r.state.timeline.minute,60);
});
test('mixed-mode automatic advance reports actual distance for both modes',()=>{
 const s=run(owned({week:weekOf('sleep')}),{type:'mobility.configure',preference:'walk'}).state,a=move(s,'gym','bike');
 const r=run(a,{type:'routine.advance',minutes:20});
 assert.equal(r.elapsed,20);assert.deepEqual(r.activityMinutes,{travel:20});
 assert.deepEqual(r.travelMeters,{walk:1280,bike:880,car:0,bus:0});
 assert.equal(r.state.place,'home');assert.deepEqual(currentBicyclePosition(r.state),{node:'gym'});
});

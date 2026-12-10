import test from 'node:test';
import assert from 'node:assert/strict';
import {walkingGraph,walkingMetersPerMinute,nodePosition,planWalking,validateWalkingRoute,walkingProgress,walkingCoordinates,currentWalkingPosition,travelEstimate,walkingRouteGeometry} from '../web/domain/walking.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {validateMinuteFood} from '../web/domain/minute-food.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,destination)=>run(s,{type:'activity.start',id:'travel',destination}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});

test('pedestrian graph connects every place with positive symmetric routes',()=>{
 const ids=Object.keys(walkingGraph.nodes);
 assert.equal(walkingMetersPerMinute,80);
 for(const a of ids)for(const b of ids){
  const route=planWalking(nodePosition(a),b),reverse=planWalking(nodePosition(b),a);
  assert.equal(route.meters,reverse.meters);
  assert.equal(route.meters,route.duration*80);
  if(a===b){assert.equal(route.duration,0);continue;}
  assert.ok(validateWalkingRoute(route));assert.ok(route.duration>0);
  assert.deepEqual(walkingProgress(route,0).position,{node:a});
  assert.deepEqual(walkingProgress(route,route.duration).position,{node:b});
 }
 assert.equal(planWalking(nodePosition('home'),'work').duration,12);
 assert.equal(planWalking(nodePosition('home'),'gym').duration,16);
 assert.equal(planWalking(nodePosition('home'),'school').duration,8);
});
test('route follows connected edges with exact segment boundaries',()=>{
 const route=planWalking(nodePosition('home'),'gym');
 assert.equal(route.segments.length,2);
 assert.deepEqual(walkingProgress(route,8).position,{node:'school'});
 assert.equal(walkingProgress(route,8).segmentIndex,1);
 const p=walkingProgress(route,5);
 assert.equal(p.travelledMeters,400);assert.equal(p.remainingMeters,880);
 assert.deepEqual(p.position,{edge:'home:school',offset:400});
 assert.deepEqual(walkingCoordinates(p.position),{x:36.25,y:39.375});
});
test('unknown destinations, invalid offsets and forged routes are rejected',()=>{
 assert.throws(()=>planWalking(nodePosition('home'),'unknown'),{code:'NO_ROUTE'});
 assert.throws(()=>planWalking({edge:'home:work',offset:81},'gym'),{code:'INVALID_WALK_POSITION'});
 const route=planWalking(nodePosition('home'),'work');
 assert.throws(()=>validateWalkingRoute({...route,meters:80,duration:1}));
 assert.throws(()=>validateWalkingRoute({...route,segments:[{...route.segments[0],to:80}]}));
});
test('walking occupies actual time and does not permit remote activities',()=>{
 const s=createMinuteGame({profile:'basic',walking:true}),a=start(s,'work');
 assert.equal(a.place,null);assert.equal(a.timeline.activity.end,12);
 const b=advance(a,5);
 assert.equal(b.state.place,null);assert.equal(b.paid,0);
 assert.deepEqual(currentWalkingPosition(b.state),{edge:'home:work',offset:400});
 assert.equal(executeMinuteCommand(b.state,{type:'activity.start',id:'work'}).code,'ACTIVITY_BUSY');
 const c=advance(b.state,100);
 assert.equal(c.elapsed,7);assert.equal(c.state.place,'work');assert.equal(c.state.timeline.minute,12);
 assert.equal(c.state.moneyCents,'45000');assert.equal(c.state.timeline.activity,null);
 assert.deepEqual(c.state.mobility.position,{node:'work'});
});
test('cancellation preserves roadside position and blocks building-specific actions',()=>{
 const a=advance(start(createMinuteGame({profile:'basic',walking:true}),'work'),5).state;
 const s=run(a,{type:'activity.cancel'}).state;
 assert.equal(s.timeline.minute,5);assert.equal(s.place,null);
 assert.deepEqual(s.mobility.position,{edge:'home:work',offset:400});
 assert.equal(executeMinuteCommand(s,{type:'activity.start',id:'eat'}).code,'WRONG_LOCATION');
 assert.equal(executeMinuteCommand(s,{type:'activity.start',id:'work'}).code,'WRONG_LOCATION');
 const back=start(loadMinuteGame(JSON.stringify(s)),'home');
 assert.equal(back.timeline.activity.end,10);
 assert.equal(advance(back,5).state.place,'home');
});
test('redirect begins at current point, with no free distance or time',()=>{
 const a=advance(start(createMinuteGame({walking:true,profile:'basic'}),'work'),5).state;
 const r=run(a,{type:'travel.redirect',destination:'school'});
 assert.equal(r.elapsed,0);assert.equal(r.state.timeline.minute,5);
 assert.deepEqual(r.state.timeline.activity.route.origin,{edge:'home:work',offset:400});
 assert.equal(r.state.timeline.activity.route.meters,1040);
 assert.equal(r.state.timeline.activity.end,18);
 const b=advance(r.state,13);assert.equal(b.state.place,'school');
 assert.equal(b.state.timeline.minute,18);
 const invalid=executeMinuteCommand(a,{type:'travel.redirect',destination:'unknown'});
 assert.equal(invalid.ok,false);assert.equal(invalid.state,a);
});
test('save in transit and chunked advancement cross midnight identically',()=>{
 const startState=start(createMinuteGame({profile:'basic',walking:true,minute:1435}),'gym');
 const whole=advance(startState,16);
 let state=startState,receipts=[];
 for(let i=0;i<16;i++){
  const r=advance(state,1);state=loadMinuteGame(JSON.stringify(r.state));receipts.push(...r.receipts);
 }
 assert.deepEqual(state,whole.state);assert.deepEqual(receipts,whole.receipts);
 assert.equal(state.timeline.minute,1451);assert.equal(state.place,'gym');
 assert.equal(state.moneyCents,'43800');
 assert.equal(receipts.filter(x=>x.reason==='daily.housing').length,1);
});
test('saved route duration and logical location cannot be forged',()=>{
 const s=start(createMinuteGame({walking:true}),'gym');
 for(const change of [x=>x.place='gym',x=>x.timeline.activity.end++,x=>x.timeline.activity.route.meters=80,x=>x.mobility.position={node:'work'}]){
  const copy=structuredClone(s);change(copy);
  assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.equal(executeMinuteCommand(createMinuteGame({walking:true}),{type:'activity.start',id:'travel',destination:'work',duration:1}).code,'INVALID_DURATION');
});
test('explicit enable keeps existing state and is forbidden in an active legacy trip',()=>{
 const s=createMinuteGame({profile:'basic'}),a=start(s,'work');
 assert.equal(executeMinuteCommand(a,{type:'mobility.enable'}).code,'ACTIVITY_BUSY');
 const r=run(s,{type:'mobility.enable'});
 assert.equal(r.state.timeline.minute,0);assert.equal(r.state.moneyCents,s.moneyCents);
 assert.deepEqual(r.state.mobility.position,{node:'home'});
 assert.equal(travelEstimate(r.state,'work'),12);
 assert.equal(executeMinuteCommand(r.state,{type:'mobility.enable'}).code,'MOBILITY_ALREADY_ENABLED');
});
test('automatic routine uses walking ETA before starting paid work',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,week:weekOf('work')});
 const r=auto(s,60);
 assert.deepEqual(r.activityMinutes,{travel:12,work:48});
 assert.equal(r.paid,48);assert.equal(r.state.moneyCents,'45720');
 assert.equal(r.state.place,'work');
});
test('routine resumes from a roadside stop without teleporting',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,week:weekOf('work')});
 const a=advance(start(s,'work'),5).state;
 const stop=run(a,{type:'activity.cancel'}).state;
 const r=auto(stop,55);
 assert.deepEqual(r.activityMinutes,{travel:7,work:48});
 assert.equal(r.state.place,'work');assert.equal(r.state.timeline.minute,60);
});
test('food errands use actual travel time and retain real ingredient cost',()=>{
 const s=createMinuteGame({profile:'basic',walking:true,food:true,week:weekOf('rest')});
 const r=auto(s,199);
 assert.deepEqual(r.activityMinutes,{travel:24,'domestic.buy':20,'domestic.store':5,'domestic.cook':150});
 assert.equal(r.state.food.cooked,14);assert.equal(r.state.moneyCents,'41920');
 assert.equal(r.state.place,'home');
});
test('four weeks of walking and automatic meals keep paid hours and food conserved',t=>{
 let s=createMinuteGame({profile:'learning',walking:true,food:true});
 for(let week=0;week<4;week++){
  const before=s;let paid=0,travel=0,missed=0;
  for(let day=0;day<7;day++){
   const r=auto(s,1440);
   assert.equal(r.elapsed,1440,r.code);
   paid+=r.paid;travel+=r.activityMinutes.travel??0;
   missed+=r.decisions.filter(d=>d.reason==='no_prepared_meal').length;
   assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(s.moneyCents));
   s=loadMinuteGame(JSON.stringify(r.state));
   assert.ok(validateMinuteFood(s.food,s.timeline.minute));
  }
  const report={week:week+1,paid,travel,eaten:s.food.eaten-before.food.eaten,missed,health:s.needs.health/6000,balance:s.moneyCents};
  t.diagnostic(JSON.stringify(report));
  assert.equal(paid,1800);assert.ok(report.eaten>=14,JSON.stringify(report));assert.ok(report.health>0);
 }
 assert.equal(s.timeline.minute,40320);
});
test('walking plus food weekly advance equals seven daily save/load steps',()=>{
 const s=createMinuteGame({profile:'learning',walking:true,food:true}),whole=auto(s,10080);
 let current=s;
 for(let i=0;i<7;i++)current=loadMinuteGame(JSON.stringify(auto(current,1440).state));
 assert.deepEqual(current,whole.state);
});

test('route overlay geometry splits exactly at the physical position across segments',()=>{
 const route=planWalking(nodePosition('home'),'gym');
 const first=walkingRouteGeometry(route);
 assert.deepEqual(first.traversed,[{x:20,y:25}]);
 assert.deepEqual(first.remaining,[{x:20,y:25},{x:46,y:48},{x:72,y:72}]);
 const partial=walkingRouteGeometry(route,5);
 assert.deepEqual(partial.current,{x:36.25,y:39.375});
 assert.deepEqual(partial.traversed,[{x:20,y:25},partial.current]);
 assert.deepEqual(partial.remaining,[partial.current,{x:46,y:48},{x:72,y:72}]);
 const boundary=walkingRouteGeometry(route,8);
 assert.deepEqual(boundary.traversed,[{x:20,y:25},{x:46,y:48}]);
 assert.deepEqual(boundary.remaining,[{x:46,y:48},{x:72,y:72}]);
 const end=walkingRouteGeometry(route,16);
 assert.deepEqual(end.remaining,[{x:72,y:72}]);
 assert.deepEqual(end.traversed,first.remaining);
 assert.throws(()=>walkingRouteGeometry(route,17),{code:'INVALID_WALK_PROGRESS'});
});
test('partial-edge redirection geometry begins at the exact roadside origin',()=>{
 const origin={edge:'home:work',offset:400},route=planWalking(origin,'home');
 const geometry=walkingRouteGeometry(route);
 assert.deepEqual(geometry.remaining,[walkingCoordinates(origin),{x:20,y:25}]);
 assert.deepEqual(walkingRouteGeometry(route,5).remaining,[{x:20,y:25}]);
});
test('walking save validation depends on position values, not JSON property order',()=>{
 const s=advance(start(createMinuteGame({profile:'basic',walking:true}),'work'),5).state;
 const redirected=run(s,{type:'travel.redirect',destination:'home'}).state;
 const p=redirected.mobility.position;
 redirected.mobility.position={offset:p.offset,edge:p.edge};
 assert.deepEqual(loadMinuteGame(JSON.stringify(redirected)),redirected);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticTravelLeg,transportResources,resourcesAfterLeg,transportPreference} from '../web/domain/transport-policy.mjs';
import {carFuelRequired,consumeCarFuel,validateCarFuel} from '../web/domain/car.mjs';
import {currentCarPosition,currentBicyclePosition} from '../web/domain/walking.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {foodQuantity,validateMinuteFood} from '../web/domain/minute-food.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const schedule=(first,next)=>{const w=weekOf('rest');w[1][0]=first;w[1][1]=next;return w;};
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const finish=s=>run(s,{type:'advance',minutes:s.timeline.activity.end-s.timeline.minute}).state;
const move=(s,destination,mode='car')=>finish(start(s,'travel',{destination,mode}));
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const prefer=(s,preference)=>run(s,{type:'mobility.configure',preference}).state;
const owned=(options={})=>{
 const s=createMinuteGame({profile:'basic',walking:true,place:'work',...options});
 s.moneyCents='300000';return finish(start(s,'car.buy'));
};

test('balanced mode does not drive unnecessarily on short local routes, even with ample fuel',()=>{
 const s=owned(),before=structuredClone(s);
 const walk=automaticTravelLeg(s,'home');
 assert.equal(walk.mode,'walk');assert.equal(walk.duration,12);assert.equal(walk.fuelMicrolitres,0);
 assert.deepEqual(walk.carAfter,s.mobility.car);
 const both=finish(start(s,'bicycle.buy')),cycle=automaticTravelLeg(both,'home');
 assert.equal(cycle.mode,'bike');assert.equal(cycle.duration,4);
 assert.deepEqual(cycle.carAfter,both.mobility.car);
 assert.equal(automaticTravelLeg(prefer(both,'walk'),'home').mode,'walk');
 assert.deepEqual(s,before);
});
test('explicit car preference is persistent, uses exact prepaid fuel value, and projects the next leg',()=>{
 const s=prefer(owned(),'prefer_car'),before=structuredClone(s);
 assert.equal(transportPreference(loadMinuteGame(JSON.stringify(s))),'prefer_car');
 const out=automaticTravelLeg(s,'home');
 assert.equal(out.mode,'car');assert.equal(out.duration,3);assert.equal(out.meters,960);
 assert.equal(out.reason,'preferred_car');assert.equal(out.fuelMicrolitres,72000);assert.equal(out.fuelCostMicrocents,11520000);
 assert.deepEqual(out.carAfter.position,{node:'home'});assert.equal(out.carAfter.fuelMicrolitres,4928000);
 const back=automaticTravelLeg(s,'work',{from:'home',...resourcesAfterLeg(out)});
 assert.equal(back.mode,'car');assert.equal(back.carAfter.fuelMicrolitres,4856000);
 assert.deepEqual(back.carAfter.position,{node:'work'});
 assert.deepEqual(s,before);
 assert.deepEqual(transportResources(s).car,s.mobility.car);
});
test('balanced mode drives only when a genuine tight window or existing lateness warrants it',()=>{
 const s=finish(start(owned(),'bicycle.buy'));
 assert.equal(automaticTravelLeg(s,'home',{maxMinutes:4}).mode,'bike');
 const tight=automaticTravelLeg(s,'home',{maxMinutes:3});
 assert.equal(tight.mode,'car');assert.equal(tight.reason,'car_deadline');
 const late=automaticTravelLeg(s,'home',{maxMinutes:0,urgent:true});
 assert.equal(late.mode,'car');assert.equal(late.reason,'car_reduce_lateness');
 assert.equal(automaticTravelLeg(prefer(s,'walk'),'home',{maxMinutes:3,urgent:true}).mode,'walk');
});
test('preferred car cannot enter park, move remotely, or move the parked bicycle',()=>{
 const both=prefer(finish(start(owned(),'bicycle.buy')),'prefer_car');
 const out=automaticTravelLeg(both,'home');
 assert.equal(out.mode,'car');assert.deepEqual(out.bicycleAfter,{node:'work'});
 const park=automaticTravelLeg(both,'park');
 assert.equal(park.mode,'bike');assert.deepEqual(park.carAfter.position,{node:'work'});
 const home=move(both,'home','walk');
 assert.equal(automaticTravelLeg(home,'gym',{maxMinutes:1,urgent:true}).mode,'walk');
 assert.deepEqual(currentCarPosition(home),{node:'work'});
 assert.deepEqual(currentBicyclePosition(home),{node:'work'});
});
test('automatic driving preserves enough fuel to reach the station even if a one-way manual trip is possible',()=>{
 const s=prefer(owned(),'prefer_car');
 s.mobility.car=consumeCarFuel(s.mobility.car,65000);
 assert.equal(s.mobility.car.fuelMicrolitres,125000);
 const leg=automaticTravelLeg(s,'home',{maxMinutes:3,urgent:true});
 assert.equal(leg.mode,'walk');assert.deepEqual(leg.carAfter,s.mobility.car);
 const manual=move(s,'home');
 assert.equal(manual.mobility.car.fuelMicrolitres,53000);
 const home=move(owned(),'home');
 home.mobility.car=consumeCarFuel(home.mobility.car,64700);
 assert.equal(automaticTravelLeg(prefer(home,'prefer_car'),'work').mode,'car');
});
test('last-minute commute drives to preserve a complete paid hour, without another fuel debit',()=>{
 const s=move(owned({minute:24,week:schedule('rest','work')}),'home');
 assert.equal(s.timeline.minute,57);assert.equal(s.moneyCents,'60000');
 const r=auto(s,63);
 assert.deepEqual(r.activityMinutes,{travel:3,work:60});assert.equal(r.paid,60);
 assert.deepEqual(r.travelMeters,{walk:0,bike:0,car:960,bus:0});
 assert.equal(r.state.timeline.minute,120);assert.equal(r.state.moneyCents,'60900');
 assert.equal(r.state.mobility.car.fuelMicrolitres,4856000);
 assert.deepEqual(currentCarPosition(r.state),{node:'work'});
 assert.equal(r.receipts.filter(e=>e.reason==='vehicle.fuel').length,0);
 assert.equal(r.decisions[0].reason,'upcoming_obligation');assert.equal(r.decisions[0].transportReason,'car_deadline');
 assert.equal(r.decisions[0].fuelMicrolitres,72000);
});
test('preferred car reserves the actual departure; insufficient fuel instead reserves walking time',()=>{
 const s=prefer(move(owned({week:schedule('rest','work')}),'home'),'prefer_car');
 assert.equal(s.timeline.minute,33);
 const r=auto(s,87);
 assert.deepEqual(r.activityMinutes,{rest:24,travel:3,work:60});
 assert.equal(r.paid,60);assert.equal(r.decisions.find(d=>d.reason==='upcoming_obligation').minute,57);
 const low=structuredClone(s);low.mobility.car=consumeCarFuel(low.mobility.car,65000);
 assert.equal(low.mobility.car.fuelMicrolitres,53000);
 const fallback=auto(low,87);
 assert.deepEqual(fallback.activityMinutes,{rest:15,travel:12,work:60});
 assert.equal(fallback.paid,60);assert.equal(fallback.travelMeters.car,0);
 assert.deepEqual(fallback.state.mobility.car,low.mobility.car);
});
test('automatic food errand uses both projected car legs and returns just before sleep',()=>{
 const s=prefer(move(owned({minute:1,food:true,week:schedule('rest','sleep')}),'home'),'prefer_car');
 assert.equal(s.timeline.minute,34);
 const r=auto(s,26);
 assert.deepEqual(r.activityMinutes,{travel:6,'domestic.buy':20});
 assert.deepEqual(r.travelMeters,{walk:0,bike:0,car:1920,bus:0});
 assert.equal(r.state.place,'home');assert.equal(r.state.timeline.minute,60);
 assert.equal(r.state.moneyCents,'56920');assert.equal(foodQuantity(r.state.food,'bag'),28);
 assert.equal(r.state.mobility.car.fuelMicrolitres,4784000);
 assert.deepEqual(currentCarPosition(r.state),{node:'home'});
 assert.equal(r.receipts.filter(e=>e.reason==='inventory.purchase').length,1);
 assert.equal(r.receipts.filter(e=>e.reason==='vehicle.fuel').length,0);
 assert.deepEqual(auto(r.state,60).activityMinutes,{sleep:60});
});
test('food planner defers a round trip when the projected remaining fuel would require a slower return',()=>{
 const s=prefer(move(owned({minute:1,food:true,week:schedule('rest','sleep')}),'home'),'prefer_car');
 s.mobility.car=consumeCarFuel(s.mobility.car,63700);
 assert.equal(s.mobility.car.fuelMicrolitres,150500);
 const first=automaticTravelLeg(s,'work');
 assert.equal(first.mode,'car');assert.equal(first.carAfter.fuelMicrolitres,78500);
 assert.equal(automaticTravelLeg(s,'home',{from:'work',...resourcesAfterLeg(first),maxMinutes:3}).mode,'walk');
 const r=auto(s,26);
 assert.deepEqual(r.activityMinutes,{rest:26});
 assert.equal(r.state.place,'home');assert.equal(r.state.food.bought.rice,0);
 assert.deepEqual(r.state.mobility.car,s.mobility.car);assert.equal(r.state.moneyCents,s.moneyCents);
});
test('four-week combined car preference, meals and routine simulation conserves work, money and tank',t=>{
 let s=owned({profile:'learning',food:true});
 s=finish(start(s,'car.refuel',{litres:15}));s=finish(start(s,'bicycle.buy'));
 s=prefer(s,'prefer_car');
 const initial=s;let totalCar=0,totalFuel=0,totalPaid=0;
 for(let week=0;week<4;week++){
  const before=s;let paid=0,driven=0,cycled=0,walked=0;
  for(let day=0;day<7;day++){
   const r=auto(s,1440);assert.equal(r.elapsed,1440,r.code);
   paid+=r.paid;driven+=r.travelMeters.car;cycled+=r.travelMeters.bike;walked+=r.travelMeters.walk;
   assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(s.moneyCents));
   assert.ok(validateMinuteFood(r.state.food,r.state.timeline.minute));assert.ok(validateCarFuel(r.state.mobility.car));
   assert.equal(r.receipts.filter(e=>e.reason==='vehicle.fuel'||e.reason==='vehicle.purchase').length,0);
   s=loadMinuteGame(JSON.stringify(r.state));
  }
  totalCar+=driven;totalFuel+=carFuelRequired(driven);totalPaid+=paid;
  const report={week:week+1,paid,driven,cycled,walked,eaten:s.food.eaten-before.food.eaten,fuel:s.mobility.car.fuelMicrolitres,health:s.needs.health/6000,balance:s.moneyCents};
  t.diagnostic(JSON.stringify(report));
  assert.equal(paid,1800);assert.ok(report.eaten>=14,JSON.stringify(report));assert.ok(report.health>=50,JSON.stringify(report));
  assert.equal(before.mobility.car.fuelMicrolitres-s.mobility.car.fuelMicrolitres,carFuelRequired(driven));
 }
 assert.ok(totalCar>0);assert.equal(totalPaid,7200);
 assert.equal(initial.mobility.car.fuelMicrolitres-s.mobility.car.fuelMicrolitres,totalFuel);
 assert.equal(s.timeline.minute-initial.timeline.minute,40320);
});
test('weekly automatic multimodal advance is identical to daily chunks and reloads',()=>{
 const s=prefer(owned({profile:'learning',food:true}),'prefer_car'),whole=auto(s,10080);
 let current=s,meters={walk:0,bike:0,car:0,bus:0},receipts=[],moves=[],decisions=[];
 for(let i=0;i<7;i++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  for(const k of Object.keys(meters))meters[k]+=r.travelMeters[k];
  receipts.push(...r.receipts);moves.push(...r.foodMovements);decisions.push(...r.decisions);
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(meters,whole.travelMeters);
 assert.deepEqual(receipts,whole.receipts);assert.deepEqual(moves,whole.foodMovements);assert.deepEqual(decisions,whole.decisions);
 assert.ok(meters.car>0);
});

test('ending a flexible activity is not a reason to burn fuel for a short optional visit',()=>{
 const s=owned({minute:27,week:schedule('train','rest')});
 assert.equal(s.timeline.minute,57);
 const quote=automaticTravelLeg(s,'gym',{maxMinutes:3,carDeadline:false});
 assert.equal(quote.mode,'walk');
 const r=auto(s,3);
 assert.equal(r.travelMeters.car,0);assert.equal(r.travelMeters.walk,240);
 assert.equal(r.state.timeline.activity.route.mode,'walk');
 assert.equal(r.state.mobility.car.fuelMicrolitres,s.mobility.car.fuelMicrolitres);
});

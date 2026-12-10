import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {automaticTravelLeg,transportResources,resourcesAfterLeg} from '../web/domain/transport-policy.mjs';
import {busPolicyAt,automaticFareAllowed} from '../web/domain/bus-budget.mjs';
import {planBusTravel,nodePosition,currentBicyclePosition,currentCarPosition} from '../web/domain/walking.mjs';
import {essentialReserveCents} from '../web/domain/fuel-budget.mjs';
import {foodQuantity,validateMinuteFood} from '../web/domain/minute-food.mjs';
import {clockParts} from '../web/domain/clock.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const schedule=(first,next)=>{const w=weekOf('rest');w[1][6]=first;w[1][7]=next;return w;};
const game=(options={})=>createMinuteGame({profile:'basic',walking:true,minute:397,week:weekOf('rest'),...options});
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const finish=s=>advance(s,s.timeline.activity.end-s.timeline.minute);
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const config=(s,enabled=true,budgetCents='1200')=>run(s,{type:'transit.configure',enabled,budgetCents}).state;
const prefer=(s,preference)=>run(s,{type:'mobility.configure',preference}).state;
const fares=r=>r.receipts.filter(e=>e.reason==='transport.fare');
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};

test('automatic bus is explicit opt-in, configurable on physical mobility without owning vehicles',()=>{
 const s=game(),before=structuredClone(s);
 assert.equal(busPolicyAt(s).enabled,false);assert.equal(automaticTravelLeg(s,'work').mode,'walk');
 const configured=config(s);
 assert.equal(configured.mobility.busPolicy.enabled,true);
 assert.equal(configured.timeline.minute,s.timeline.minute);assert.equal(configured.moneyCents,s.moneyCents);
 assert.deepEqual(loadMinuteGame(JSON.stringify(configured)),configured);assert.deepEqual(s,before);
 for(const cmd of [{enabled:'yes',budgetCents:'1200'},{enabled:true,budgetCents:'-1'},{enabled:true,budgetCents:1200}]){
  reject(s,{type:'transit.configure',...cmd},'INVALID_BUS_POLICY');
 }
 reject(game({walking:false}),{type:'transit.configure',enabled:true,budgetCents:'1200'},'MOBILITY_DISABLED');
});
test('policy compares total trip duration including wait, price and protected arrival deadlines',()=>{
 const s=config(game());
 const b=automaticTravelLeg(s,'work');
 assert.equal(b.mode,'bus');assert.equal(b.duration,6);assert.equal(b.boardMinute,400);
 assert.equal(b.arrivalMinute,403);assert.equal(b.reason,'bus_time_value');assert.equal(b.fareCents,'150');
 assert.equal(automaticTravelLeg(s,'work',{departureMinute:401}).mode,'walk');
 const smallSaving=automaticTravelLeg(s,'work',{departureMinute:394,asOfMinute:394,maxMinutes:9});
 assert.equal(smallSaving.mode,'bus');assert.equal(smallSaving.reason,'bus_deadline');
 assert.equal(automaticTravelLeg(s,'work',{departureMinute:394,asOfMinute:394,maxMinutes:9,carDeadline:false}).mode,'walk');
 assert.equal(automaticTravelLeg(prefer(s,'walk'),'work').mode,'walk');
 assert.equal(automaticTravelLeg(config(game({minute:0})),'work').mode,'walk');
});
test('projected future leg uses its real timetable and remaining weekly ticket allowance',()=>{
 const s=config(game({minute:400}),true,'150'),before=structuredClone(s);
 const out=automaticTravelLeg(s,'work');
 assert.equal(out.mode,'bus');assert.equal(out.duration,3);
 assert.equal(out.transitAfter.cashCents,'44850');assert.equal(out.transitAfter.asOfMinute,403);
 assert.equal(out.transitAfter.busPolicy.spentCents,'150');
 const back=automaticTravelLeg(s,'home',{from:'work',...resourcesAfterLeg(out),departureMinute:416});
 assert.equal(back.mode,'walk');assert.equal(back.transitAfter.cashCents,'44850');
 const two=config(s,true,'300'),first=automaticTravelLeg(two,'work');
 const second=automaticTravelLeg(two,'home',{from:'work',...resourcesAfterLeg(first),departureMinute:416});
 assert.equal(second.mode,'bus');assert.equal(second.duration,3);
 assert.equal(second.transitAfter.cashCents,'44700');assert.equal(second.transitAfter.busPolicy.spentCents,'300');
 const missed=automaticTravelLeg(two,'home',{from:'work',...resourcesAfterLeg(first),departureMinute:417});
 assert.equal(missed.mode,'walk');
 assert.deepEqual(s,before);
});
test('protected departure catches the actual bus instead of resting past its departure',()=>{
 const s=config(game({week:schedule('rest','work')})),r=auto(s,83);
 assert.equal(r.state.timeline.minute,480);assert.equal(r.state.place,'work');assert.equal(r.paid,60);
 assert.deepEqual(r.activityMinutes,{rest:20,travel:3,work:60});
 assert.deepEqual(r.travelMeters,{walk:0,bike:0,car:0,bus:960});
 assert.equal(r.state.moneyCents,'45750');assert.equal(r.state.mobility.busPolicy.spentCents,'150');
 const trip=r.decisions.find(d=>d.mode==='bus');
 assert.equal(trip.minute,400);assert.equal(trip.boardMinute,400);assert.equal(trip.arrivalMinute,403);
 assert.equal(fares(r).length,1);assert.equal(fares(r)[0].automatic,true);assert.equal(fares(r)[0].minute,400);
});
test('boarding allowance is charged once; preboarding cancellation is free and manual fare cannot be spoofed',()=>{
 const s=config(game({minute:397,week:schedule('train','rest')}));
 const a=auto(s,2);
 assert.equal(a.state.timeline.activity.route.mode,'bus');assert.equal(a.state.timeline.activity.automaticTransit,true);
 assert.equal(a.state.timeline.activity.transitFarePaid,false);assert.equal(a.state.moneyCents,'45000');
 assert.equal(a.state.mobility.busPolicy.spentCents,'0');assert.equal(fares(a).length,0);
 reject(a.state,{type:'transit.configure',enabled:false,budgetCents:'0'},'ACTIVITY_BUSY');
 const stop=run(a.state,{type:'activity.cancel'}).state;
 assert.equal(stop.moneyCents,'45000');assert.equal(stop.mobility.busPolicy.spentCents,'0');
 const r=finish(loadMinuteGame(JSON.stringify(a.state)));
 assert.equal(r.state.place,'gym');assert.equal(r.state.moneyCents,'44850');
 assert.equal(r.state.mobility.busPolicy.spentCents,'150');assert.equal(fares(r).length,1);
 const manual=start(config(game({minute:400}),true,'0'),'travel',{destination:'work',mode:'bus',automaticTransit:true});
 assert.equal(manual.timeline.activity.automaticTransit,undefined);
 const m=finish(manual);
 assert.equal(m.state.moneyCents,'44850');assert.equal(m.state.mobility.busPolicy.spentCents,'0');assert.equal(fares(m)[0].automatic,undefined);
});
test('allowance exhaustion or insufficient protected cash falls back to walking without a fare',()=>{
 const s=config(game({minute:400}),true,'150');
 const r=finish(start(s,'travel',{destination:'work',mode:'bus'}));
 assert.equal(r.state.mobility.busPolicy.spentCents,'0');
 const first=auto(config(game({minute:397,week:schedule('rest','work')}),true,'150'),6);
 assert.equal(first.state.mobility.busPolicy.spentCents,'150');
 const used=config(config(first.state,false,'150'),true,'150');
 assert.equal(automaticTravelLeg(used,'home',{departureMinute:416}).mode,'walk');
 const low=config(game({minute:400,food:true}));
 assert.equal(essentialReserveCents(low),'12800');
 low.moneyCents='12949';assert.equal(automaticTravelLeg(low,'work').mode,'walk');
 low.moneyCents='12950';assert.equal(automaticTravelLeg(low,'work').mode,'bus');
 assert.equal(automaticTravelLeg(config(low,true,'149'),'work').mode,'walk');
});
test('new calendar week permits a fresh fare but projected midnight housing still needs cash',()=>{
 const s=config(game({minute:400}),true,'150'),before=structuredClone(s);
 s.mobility.busPolicy.spentCents='150';
 const nextMonday=8640+400;
 const q=automaticTravelLeg(s,'work',{departureMinute:nextMonday});
 assert.equal(q.mode,'bus');assert.equal(q.transitAfter.busPolicy.weekIndex,1);
 assert.equal(q.transitAfter.busPolicy.spentCents,'150');
 assert.equal(q.transitAfter.cashCents,'37650');
 assert.equal(clockParts(nextMonday).weekIndex,1);
 const poor=structuredClone(s);poor.moneyCents='13000';
 const route=planBusTravel(nodePosition('home'),'work',nextMonday);
 assert.equal(automaticFareAllowed(poor,route),false);
 assert.equal(automaticTravelLeg(poor,'work',{departureMinute:nextMonday}).mode,'walk');
 assert.equal(s.moneyCents,before.moneyCents);
});
test('automatic shopping uses real bus outward and a timely pedestrian return before sleep',()=>{
 const s=config(game({minute:376,food:true,week:schedule('rest','sleep')}),true,'150');
 const r=auto(s,44);
 assert.equal(r.state.timeline.minute,420);assert.equal(r.state.place,'home');
 assert.equal(r.state.moneyCents,'41770');
 assert.equal(foodQuantity(r.state.food,'bag'),28);
 assert.deepEqual(r.travelMeters,{walk:960,bike:0,car:0,bus:960});
 assert.equal(r.activityMinutes['domestic.buy'],20);assert.equal(r.activityMinutes.travel,19);
 assert.equal(fares(r).length,1);assert.equal(r.state.mobility.busPolicy.spentCents,'150');
 assert.deepEqual(auto(r.state,60).activityMinutes,{sleep:60});
});
test('real private resources remain parked if public transport is selected; faster cycle wins',()=>{
 let s=game({minute:357,place:'work'});s.moneyCents='300000';
 s=finish(start(s,'car.buy')).state;s=finish(start(s,'bicycle.buy')).state;
 assert.equal(s.timeline.minute,397);
 const both=config(s),home=automaticTravelLeg(both,'home',{departureMinute:416});
 assert.equal(home.mode,'bike');
 const remote=run(both,{type:'activity.start',id:'travel',destination:'home',mode:'walk'}).state;
 const arrived=finish(remote).state;
 const quote=automaticTravelLeg(arrived,'work',{departureMinute:420});
 assert.equal(quote.mode,'bus');assert.deepEqual(quote.carAfter,arrived.mobility.car);
 assert.deepEqual(quote.bicycleAfter,arrived.mobility.bicycle.position);
 assert.deepEqual(currentCarPosition(arrived),{node:'work'});assert.deepEqual(currentBicyclePosition(arrived),{node:'work'});
});
test('tampered policy and automatic active trip cannot bypass persisted budget validation',()=>{
 const s=config(game({minute:397,week:schedule('train','rest')}));
 const a=auto(s,2).state;
 for(const change of [x=>x.mobility.busPolicy.enabled=false,x=>x.mobility.busPolicy.budgetCents='0',
  x=>x.mobility.busPolicy.spentCents='1',x=>x.mobility.busPolicy.weekIndex=99,x=>x.timeline.activity.automaticTransit=false]){
  const copy=structuredClone(a);change(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 const paid=advance(a,2).state;
 assert.equal(paid.timeline.activity.transitFarePaid,true);
 paid.mobility.busPolicy.spentCents='0';assert.throws(()=>loadMinuteGame(JSON.stringify(paid)));
});
test('four weeks of bus-enabled automatic meals and work retain exact receipts, calendar allowance and save/load',t=>{
 let s=config(createMinuteGame({profile:'learning',walking:true,food:true}));
 const startMinute=s.timeline.minute,spending=new Map();let totalBus=0,totalFare=0,totalPaid=0;
 for(let week=0;week<4;week++){
  const before=s;let paid=0,bus=0,walk=0,spent=0;
  for(let day=0;day<7;day++){
   const r=auto(s,1440);assert.equal(r.elapsed,1440,r.code);
   paid+=r.paid;bus+=r.travelMeters.bus;walk+=r.travelMeters.walk;
   assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(s.moneyCents));
   for(const e of fares(r)){
    assert.equal(e.automatic,true);const key=clockParts(e.minute).weekIndex;
    const cost=Number(-BigInt(e.deltaCents));spending.set(key,(spending.get(key)??0)+cost);
    spent+=cost;assert.ok(spending.get(key)<=1200);
   }
   assert.ok(validateMinuteFood(r.state.food,r.state.timeline.minute));
   assert.ok(BigInt(busPolicyAt(r.state).spentCents)<=1200n);
   s=loadMinuteGame(JSON.stringify(r.state));
  }
  totalBus+=bus;totalFare+=spent;totalPaid+=paid;
  const report={week:week+1,paid,bus,walk,spent,eaten:s.food.eaten-before.food.eaten,health:s.needs.health/6000,balance:s.moneyCents};
  t.diagnostic(JSON.stringify(report));
  assert.equal(paid,1800);assert.ok(report.eaten>=14,JSON.stringify(report));assert.ok(report.health>=50,JSON.stringify(report));
 }
 assert.ok(totalBus>0);assert.ok(totalFare>0);assert.equal(totalPaid,7200);assert.equal(s.timeline.minute-startMinute,40320);
 t.diagnostic(JSON.stringify({totalBus,totalFare,totalPaid,spending:[...spending]}));
});
test('bus-enabled week has identical state, fare receipts and distance in daily save/load chunks',()=>{
 const s=config(createMinuteGame({profile:'learning',walking:true,food:true})),whole=auto(s,10080);
 let current=s,meters={walk:0,bike:0,car:0,bus:0},minutes={walk:0,wait:0,ride:0},receipts=[],moves=[],decisions=[];
 for(let i=0;i<7;i++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  for(const k of Object.keys(meters))meters[k]+=r.travelMeters[k];
  for(const k of Object.keys(minutes))minutes[k]+=r.transitMinutes[k];
  receipts.push(...r.receipts);moves.push(...r.foodMovements);decisions.push(...r.decisions);
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(meters,whole.travelMeters);assert.deepEqual(minutes,whole.transitMinutes);
 assert.deepEqual(receipts,whole.receipts);assert.deepEqual(moves,whole.foodMovements);assert.deepEqual(decisions,whole.decisions);
});

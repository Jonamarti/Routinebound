import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {autoFuelRules,fuelPolicyAt,essentialReserveCents,quoteAutomaticFuel} from '../web/domain/fuel-budget.mjs';
import {forecastFuelDemand,planFuelProvision} from '../web/domain/minute-fuel-plan.mjs';
import {carFuelRequired,consumeCarFuel,validateCarFuel} from '../web/domain/car.mjs';
import {currentCarPosition} from '../web/domain/walking.mjs';
import {clockParts} from '../web/domain/clock.mjs';
import {validateMinuteFood} from '../web/domain/minute-food.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const schedule=(first,next)=>{const w=weekOf('rest');w[1][0]=first;w[1][1]=next;return w;};
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const finish=s=>advance(s,s.timeline.activity.end-s.timeline.minute).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const move=(s,destination,mode='car')=>finish(start(s,'travel',{destination,mode}));
const owned=(options={})=>{const s=createMinuteGame({profile:'basic',walking:true,place:'work',week:weekOf('rest'),...options});s.moneyCents='300000';return finish(start(s,'car.buy'));};
const config=(s,enabled=true,budgetCents='1600')=>run(s,{type:'fuel.configure',enabled,budgetCents}).state;
const prefer=(s,preference='prefer_car')=>run(s,{type:'mobility.configure',preference}).state;
const deplete=(s,meters=40000)=>({...s,mobility:{...s.mobility,car:consumeCarFuel(s.mobility.car,meters)}});
const plan=s=>planFuelProvision(s,minuteActivities,minuteDurations);
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const fuelReceipts=r=>r.receipts.filter(e=>e.reason==='vehicle.fuel');
test('auto refuel is opt-in, configurable only with an owned car, and persists without changing time or money',()=>{
 const empty=createMinuteGame({walking:true});
 reject(empty,{type:'fuel.configure',enabled:true,budgetCents:'1600'},'CAR_UNAVAILABLE');
 const s=deplete(owned());
 assert.equal(fuelPolicyAt(s).enabled,false);assert.equal(plan(s),null);
 assert.deepEqual(auto(s,5).activityMinutes,{rest:5});
 for(const command of [{enabled:'yes',budgetCents:'1600'},{enabled:true,budgetCents:'-1'},{enabled:true,budgetCents:1600}]){
  reject(s,{type:'fuel.configure',...command},'INVALID_FUEL_POLICY');
 }
 const configured=config(s);
 assert.equal(configured.timeline.minute,s.timeline.minute);assert.equal(configured.moneyCents,s.moneyCents);
 assert.deepEqual(configured.mobility.car,s.mobility.car);
 assert.equal(configured.mobility.fuelPolicy.enabled,true);
 assert.deepEqual(loadMinuteGame(JSON.stringify(configured)),configured);
 const a=auto(configured,2).state;
 reject(a,{type:'fuel.configure',enabled:false,budgetCents:'0'},'ACTIVITY_BUSY');
});
test('read-only 24-hour demand forecast can trigger fuel provisioning above the habitual threshold',()=>{
 const week=weekOf('rest');for(let h=1;h<24;h++)week[1][h]=h%2?'sleep':'train';
 const s=config(deplete(owned({week}),38666)),before=structuredClone(s);
 assert.ok(s.mobility.car.fuelMicrolitres>autoFuelRules.lowMicrolitres);
 assert.ok(forecastFuelDemand(s,minuteActivities)>s.mobility.car.fuelMicrolitres);
 const p=plan(s);assert.equal(p.id,'car.refuel');assert.equal(p.reason,'fuel_provision');
 assert.deepEqual(s,before);
});
test('preferred car makes a real station trip, fills once, then resumes the routine',()=>{
 const s=prefer(config(move(deplete(owned()),'home')));
 assert.equal(s.timeline.minute,33);assert.equal(s.mobility.car.fuelMicrolitres,1928000);
 const r=auto(s,20);
 assert.deepEqual(r.activityMinutes,{travel:3,'car.refuel':5,rest:12});
 assert.deepEqual(r.travelMeters,{walk:0,bike:0,car:960,bus:0});
 assert.equal(r.state.timeline.minute,53);assert.equal(r.state.place,'work');
 assert.equal(r.state.mobility.car.fuelMicrolitres,10856000);
 assert.equal(r.state.mobility.car.purchasedMicrolitres,9000000);
 assert.equal(r.state.moneyCents,'58560');
 assert.equal(r.state.mobility.fuelPolicy.spentCents,'1440');
 assert.equal(fuelReceipts(r).length,1);assert.equal(fuelReceipts(r)[0].automatic,true);
 assert.equal(fuelReceipts(r)[0].deltaCents,'-1440');
 assert.deepEqual(currentCarPosition(r.state),{node:'work'});
 assert.ok(validateCarFuel(r.state.mobility.car));
 assert.equal(r.decisions[0].transportReason,'fuel_station');
 assert.equal(r.decisions[1].litres,9);
});
test('balanced mode only refuels opportunistically at station; walking preference suspends auto purchases',()=>{
 const s=config(deplete(owned()));
 const away=move(s,'home');
 assert.equal(plan(away),null);
 assert.equal(auto(away,10).travelMeters.car,0);
 assert.equal(plan(prefer(s,'walk')),null);
 const r=auto(s,5);
 assert.equal(r.state.mobility.car.fuelMicrolitres,10000000);assert.equal(r.state.moneyCents,'58720');
 assert.equal(r.state.mobility.fuelPolicy.spentCents,'1280');
});
test('weekly allowance caps litres and cannot be bypassed by disabling or reducing the policy',()=>{
 const s=config(deplete(owned()),true,'320'),r=auto(s,5);
 assert.equal(r.state.mobility.car.fuelMicrolitres,4000000);
 assert.equal(r.state.mobility.fuelPolicy.spentCents,'320');
 let low=deplete(r.state,26667);assert.equal(low.mobility.car.fuelMicrolitres,1999975);
 low=config(config(low,false,'320'),true,'320');
 assert.equal(plan(low),null);assert.equal(fuelPolicyAt(low).spentCents,'320');
 const lowered=config(low,true,'160');
 assert.equal(plan(lowered),null);assert.equal(fuelPolicyAt(lowered).spentCents,'320');
 assert.equal(auto(lowered,10).state.moneyCents,r.state.moneyCents);
});
test('essential cash reserve protects a whole week of housing and food, limiting or refusing automatic spend',()=>{
 const s=config(deplete(owned({food:true})));
 s.food.mode='manual';
 assert.equal(essentialReserveCents(s),'12800');
 s.moneyCents='12959';assert.equal(plan(s),null);
 assert.equal(auto(s,5).state.moneyCents,'12959');
 s.moneyCents='13120';const r=auto(s,5);
 assert.equal(r.state.moneyCents,'12800');assert.equal(r.state.mobility.car.fuelMicrolitres,4000000);
 assert.equal(fuelReceipts(r)[0].deltaCents,'-320');assert.equal(r.state.food.bought.rice,0);
 const noFood=config(deplete(owned()));assert.equal(essentialReserveCents(noFood),'12600');
});
test('purchase at Monday boundary counts in new calendar week and reserves the actual housing debit',()=>{
 const s=config(deplete(owned({minute:8600})),true,'160');
 assert.equal(s.timeline.minute,8630);
 const before=auto(s,5).state;
 assert.equal(before.mobility.fuelPolicy.spentCents,'160');
 assert.equal(clockParts(before.timeline.minute).weekIndex,0);
 const low=deplete(before,13334);
 assert.equal(fuelPolicyAt(low).spentCents,'160');
 const r=auto(low,5);
 assert.equal(r.state.timeline.minute,8640);
 assert.equal(r.state.mobility.fuelPolicy.weekIndex,1);assert.equal(r.state.mobility.fuelPolicy.spentCents,'160');
 assert.equal(r.state.moneyCents,'58480');
 assert.deepEqual(r.receipts.map(e=>e.reason),['vehicle.fuel','daily.housing']);
 assert.equal(r.state.mobility.car.purchasedMicrolitres,2000000);
 const exact=config(deplete(owned({minute:8605})),true,'160');
 exact.moneyCents='13960';assert.ok(quoteAutomaticFuel(exact,exact.mobility.car,8640));
 exact.moneyCents='13959';assert.equal(quoteAutomaticFuel(exact,exact.mobility.car,8640),null);
});
test('partial automatic purchase, cancellation and reload preserve the allowance and commit once',()=>{
 const s=config(deplete(owned())),a=auto(s,2);
 assert.equal(a.state.timeline.activity.id,'car.refuel');assert.equal(a.state.timeline.activity.automaticFuel,true);
 assert.equal(a.state.moneyCents,s.moneyCents);assert.equal(a.state.mobility.fuelPolicy.spentCents,'0');
 assert.equal(a.state.mobility.car.purchasedMicrolitres,0);
 const cancel=run(a.state,{type:'activity.cancel'}).state;
 assert.equal(cancel.moneyCents,s.moneyCents);assert.deepEqual(cancel.mobility.car,s.mobility.car);
 assert.equal(cancel.mobility.fuelPolicy.spentCents,'0');
 const r=advance(loadMinuteGame(JSON.stringify(a.state)),3);
 assert.equal(r.state.moneyCents,'58720');assert.equal(r.state.mobility.fuelPolicy.spentCents,'1280');
 assert.equal(fuelReceipts(r).length,1);assert.equal(fuelReceipts(r)[0].automatic,true);
 assert.deepEqual(r.state,auto(s,5).state);
});
test('manual fuel purchase is an explicit override and cannot be marked automatic by caller',()=>{
 const s=config(deplete(owned()),true,'0');
 const a=start(s,'car.refuel',{litres:2,automaticFuel:true});
 assert.equal(a.timeline.activity.automaticFuel,undefined);
 const r=advance(a,5);
 assert.equal(r.state.moneyCents,'59680');assert.equal(r.state.mobility.car.fuelMicrolitres,4000000);
 assert.equal(r.state.mobility.fuelPolicy.spentCents,'0');
 assert.equal(fuelReceipts(r)[0].automatic,undefined);
});
test('refuel does not take protected work/sleep or reserved departure time; discrete care is respected',()=>{
 const working=config(deplete(owned({week:weekOf('work')})));
 const w=auto(working,30);
 assert.equal(w.paid,30);assert.equal(fuelReceipts(w).length,0);
 const soon=prefer(config(deplete(owned({minute:25,week:schedule('rest','sleep')}))));
 assert.equal(soon.timeline.minute,55);assert.equal(plan(soon),null);
 const r=auto(soon,65);
 assert.deepEqual(r.activityMinutes,{rest:2,travel:3,sleep:60});
 assert.equal(r.state.place,'home');assert.equal(fuelReceipts(r).length,0);
 const hygiene=config(deplete(owned({week:weekOf('hygiene')})));
 assert.equal(plan(hygiene),null);
 const thirsty=config(deplete(owned()));thirsty.needs.hydration=10*6000;
 assert.equal(plan(thirsty),null);
});
test('no departure for unaffordable, unreachable or remote fuel and no speculative charges',()=>{
 const atHome=prefer(config(move(deplete(owned()),'home')));
 const poor=structuredClone(atHome);poor.moneyCents='12600';
 assert.equal(plan(poor),null);const r=auto(poor,10);
 assert.equal(r.travelMeters.car,0);assert.equal(fuelReceipts(r).length,0);
 const empty=deplete(atHome,25000);assert.equal(empty.mobility.car.fuelMicrolitres,53000);
 assert.equal(plan(empty),null);
 const remote=move(atHome,'park','walk');assert.equal(plan(remote),null);
 const late=prefer(config(move(deplete(owned({minute:24,week:schedule('rest','work')})),'home')));
 assert.equal(late.timeline.minute,57);assert.equal(plan(late),null);
 const work=auto(late,63);assert.equal(work.paid,60);assert.equal(fuelReceipts(work).length,0);
});
test('saved fuel allowance and in-progress automatic purchases reject forged accounting',()=>{
 const s=config(deplete(owned()));
 const a=auto(s,2).state;
 for(const change of [
  x=>x.mobility.fuelPolicy.spentCents='160',
  x=>x.mobility.fuelPolicy.weekIndex=99,
  x=>x.mobility.fuelPolicy.enabled=false,
  x=>x.mobility.fuelPolicy.budgetCents='0',
  x=>x.timeline.activity.automaticFuel=false,
  x=>x.timeline.activity.fuelLitres=40
 ]){
  const copy=structuredClone(a);change(copy);
  assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
});
test('four weeks of automatic fuel, food and car preference preserve time, money, food and fuel',t=>{
 // Use the ordinary weekly routine, not the isolated all-rest fixture.
 let s=createMinuteGame({profile:'learning',walking:true,food:true,place:'work'});
 s.moneyCents='300000';s=prefer(config(finish(start(s,'car.buy'))));
 const initial=s,weeklySpending=new Map();let totalCar=0,totalFuel=0,totalPurchased=0,totalPaid=0;
 for(let week=0;week<4;week++){
  const before=s;let paid=0,driven=0,automaticPurchases=0n;
  for(let day=0;day<7;day++){
   const r=auto(s,1440);assert.equal(r.elapsed,1440,r.code);
   paid+=r.paid;driven+=r.travelMeters.car;
   for(const e of fuelReceipts(r)){assert.equal(e.automatic,true);automaticPurchases-=BigInt(e.deltaCents);}
   assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(s.moneyCents));
   assert.ok(validateMinuteFood(r.state.food,r.state.timeline.minute));assert.ok(validateCarFuel(r.state.mobility.car));
   // An advance can cross Monday; the persistent accounting exposes only
   // the effective calendar-week amount, always within the configured cap.
   const p=fuelPolicyAt(r.state);weeklySpending.set(p.weekIndex,p.spentCents);
   assert.ok(BigInt(p.spentCents)<=1600n);
   s=loadMinuteGame(JSON.stringify(r.state));
  }
  totalCar+=driven;totalFuel+=carFuelRequired(driven);totalPaid+=paid;
  const purchased=s.mobility.car.purchasedMicrolitres-before.mobility.car.purchasedMicrolitres;
  totalPurchased+=purchased;
  assert.equal(automaticPurchases*1000000n,BigInt(purchased)*160n);
  assert.equal(before.mobility.car.fuelMicrolitres+purchased-s.mobility.car.fuelMicrolitres,carFuelRequired(driven));
  const report={week:week+1,paid,driven,eaten:s.food.eaten-before.food.eaten,fuel:s.mobility.car.fuelMicrolitres,purchased,autoFuelCents:automaticPurchases.toString(),health:s.needs.health/6000,balance:s.moneyCents};
  t.diagnostic(JSON.stringify(report));
  assert.equal(paid,1800);assert.ok(report.eaten>=14,JSON.stringify(report));assert.ok(report.health>=50,JSON.stringify(report));
 }
 assert.ok(totalCar>0);assert.ok(totalPurchased>0);assert.equal(totalPaid,7200);
 assert.equal(initial.mobility.car.fuelMicrolitres+totalPurchased-s.mobility.car.fuelMicrolitres,totalFuel);
 assert.equal(s.timeline.minute-initial.timeline.minute,40320);
 t.diagnostic(JSON.stringify({totalCar,totalFuel,totalPurchased,totalPaid,weeklySpending:[...weeklySpending]}));
});
test('automatic refill and routine are identical across daily chunks and save/load',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,food:true,place:'work'});
 s.moneyCents='300000';s=prefer(config(deplete(finish(start(s,'car.buy')))));
 const whole=auto(s,10080);let current=s,meters={walk:0,bike:0,car:0,bus:0},receipts=[],moves=[],decisions=[];
 for(let i=0;i<7;i++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  for(const k of Object.keys(meters))meters[k]+=r.travelMeters[k];
  receipts.push(...r.receipts);moves.push(...r.foodMovements);decisions.push(...r.decisions);
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(meters,whole.travelMeters);
 assert.deepEqual(receipts,whole.receipts);assert.deepEqual(moves,whole.foodMovements);assert.deepEqual(decisions,whole.decisions);
 assert.ok(whole.state.mobility.car.purchasedMicrolitres>0);
});

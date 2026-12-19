import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {npcActor,activePopulationIds} from '../web/application/minute-population.mjs';
import {createHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {foodQuantity,preparedPortions} from '../web/domain/minute-food.mjs';
import {bankStock} from '../web/domain/food-bank.mjs';
import {nodePosition,planWalking} from '../web/domain/walking.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const before=structuredClone(s),r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.deepEqual(r.state,before);assert.deepEqual(s,before);};
const reload=s=>loadMinuteGame(JSON.stringify(s));
const advance=(s,n)=>run(s,{type:'advance',minutes:n});
const auto=(s,n)=>run(s,{type:'routine.advance',minutes:n});
const collect=s=>run(s,{type:'foodBank.collect'});
const cancel=s=>run(s,{type:'activity.cancel'}).state;
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
function fixture({place='home',minute=480,population=false,bank=true,moneyCents='0'}={}){
 let s=createMinuteGame({profile:'basic',food:true,walking:true,place,minute,population,week:weekOf('rest')});
 s.moneyCents=moneyCents;
 s=run(s,{type:'payroll.monthly.enable'}).state;
 if(bank)s=run(s,{type:'foodBank.enable'}).state;
 return s;
}
function walk(s,destination){
 const r=run(s,{type:'activity.start',id:'travel',destination});
 return advance(r.state,r.state.timeline.activity.end-r.state.timeline.minute).state;
}
test('bank is a reachable new place and aid cannot be collected from home',()=>{
 const s=fixture();
 assert.equal(planWalking(nodePosition('home'),'food-bank').duration,11);
 assert.equal(s.foodBank.activatedAt,480);
 reject(s,{type:'foodBank.collect'},'AID_WRONG_LOCATION');
 const there=walk(s,'food-bank');
 assert.equal(there.timeline.minute,491);
 assert.equal(there.foodBank.throughMinute,491);
 assert.deepEqual(there.mobility.position,{node:'food-bank'});
 assert.equal(there.moneyCents,'0');
 assert.equal(foodQuantity(there.food,'bag'),0);
 assert.equal(bankStock(there.foodBank,'rice'),60);
});

test('authorization starts a real activity and cannot be bypassed by generic action start',()=>{
 const s=fixture({place:'food-bank',bank:false});
 reject(s,{type:'foodBank.collect'},'AID_BANK_REQUIRED');
 reject(s,{type:'activity.start',id:'aid.collect',duration:20},'AID_AUTHORIZATION_REQUIRED');
 const enabled=run(s,{type:'foodBank.enable'});
 assert.equal(enabled.aidReceipts.length,2);
 assert.equal(enabled.elapsed,0);
 const start=collect(enabled.state);
 assert.equal(start.elapsed,0);
 assert.equal(start.state.timeline.activity.id,'aid.collect');
 assert.equal(start.state.timeline.activity.end,500);
 assert.equal(start.state.foodBank.totalVisits,0);
 assert.equal(foodQuantity(start.state.food,'bag'),0);
 reject(start.state,{type:'foodBank.collect'},'ACTIVITY_BUSY');
 reject(enabled.state,{type:'foodBank.enable'},'AID_ALREADY_ENABLED');
});

test('mid-visit save and cancellation do not withdraw; actual completion settles once',()=>{
 const s=fixture({place:'food-bank'}),started=collect(s).state;
 const partial=advance(started,10);
 assert.equal(partial.state.timeline.minute,490);
 assert.equal(partial.state.foodBank.throughMinute,490);
 assert.equal(foodQuantity(partial.state.food,'bag'),0);
 assert.equal(partial.state.foodBank.totalVisits,0);
 const canceled=cancel(partial.state);
 assert.equal(canceled.foodBank.totalVisits,0);
 assert.deepEqual(canceled.foodBank,partial.state.foodBank);
 const resumed=advance(reload(partial.state),10);
 const whole=advance(started,20);
 assert.deepEqual(resumed.state,whole.state);
 assert.equal(resumed.state.timeline.minute,500);
 assert.equal(resumed.state.timeline.activity,null);
 assert.equal(resumed.state.foodBank.totalVisits,1);
 assert.equal(resumed.aidReceipts.length,1);
 assert.equal(resumed.aidReceipts[0].reason,'aid.collection');
 assert.deepEqual(resumed.state.food.aidReceived,{rice:4,vegetables:4});
 assert.equal(foodQuantity(resumed.state.food,'bag'),8);
 assert.equal(preparedPortions(resumed.state.food),0);
 assert.equal(resumed.state.moneyCents,'0');
 assert.deepEqual(resumed.receipts,[]);
 assert.equal(resumed.paid,0);
 assert.equal(resumed.state.monthlyPayroll.throughMinute,500);
 assert.equal(resumed.state.monthlyPayroll.pendingCents,'0');
 assert(resumed.state.needs.satiety<started.needs.satiety);
 reject(resumed.state,{type:'advance',minutes:1},'NO_ACTIVE_ACTIVITY');
 reject(reload(resumed.state),{type:'foodBank.collect'},'AID_COOLDOWN');
});

test('long automatic jump ends at the collection frontier, not an arbitrary frame',()=>{
 const s=collect(fixture({place:'food-bank'})).state;
 const r=auto(s,120);
 assert.equal(r.elapsed,20);
 assert.deepEqual(r.activityMinutes,{'aid.collect':20});
 assert.equal(r.state.timeline.minute,500);
 assert.equal(r.state.foodBank.totalVisits,1);
 assert.deepEqual(r.state.food.aidReceived,{rice:4,vegetables:4});
});

test('aid eligibility uses cash and food rather than pending wages; hours are enforced',()=>{
 const rich=fixture({place:'food-bank',moneyCents:'440'});
 reject(rich,{type:'foodBank.collect'},'AID_CAN_AFFORD_FOOD');
 const early=fixture({place:'food-bank',minute:479});
 reject(early,{type:'foodBank.collect'},'AID_CLOSED');
 const late=fixture({place:'food-bank',minute:1181});
 reject(late,{type:'foodBank.collect'},'AID_CLOSED');
 const s=fixture({place:'food-bank'});
 s.monthlyPayroll.pendingCents='100000';s.monthlyPayroll.activatedAt=479;
 const r=collect(s);
 assert.equal(r.state.monthlyPayroll.pendingCents,'100000');
 assert.equal(r.state.foodBank.totalVisits,0);
});

test('collection advances NPC clocks with social-boundary slicing and one shared bank',()=>{
 let s=createMinuteGame({profile:'basic',food:true,walking:true,place:'food-bank',minute:480,population:true,week:weekOf('rest')});
 s.moneyCents='0';
 s=run(s,{type:'neighborhood.enable'}).state;
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 s=run(s,{type:'payroll.monthly.enable'}).state;
 s=run(s,{type:'foodBank.enable'}).state;
 const a=collect(s).state,r=auto(a,60);
 assert.equal(r.elapsed,20);
 assert.equal(r.state.timeline.minute,500);
 assert.equal(r.aidReceipts.filter(x=>x.reason==='aid.collection').length,1);
 assert.equal(r.state.foodBank.totalVisits,1);
 for(const id of activePopulationIds(r.state.population)){
  const n=npcActor(r.state,id);
  assert.equal(n.timeline.minute,500);
  assert.equal(n.monthlyPayroll.throughMinute,500);
  assert(!Object.hasOwn(n,'foodBank'));
  assert.equal(r.npcReports[id].elapsed,20);
 }
 assert.deepEqual(reload(r.state),r.state);
 const bad=structuredClone(r.state);bad.population.actors.m.foodBank=r.state.foodBank;
 assert.throws(()=>validateMinuteGame(bad));
});

test('regular advances replenish shared bank at midnight once, with exact save continuation',()=>{
 const s=fixture({minute:1430}),rest=run(s,{type:'activity.start',id:'rest',duration:30}).state;
 const partial=advance(rest,10);
 assert.equal(partial.state.foodBank.throughMinute,1440);
 assert.equal(partial.aidReceipts.filter(x=>x.reason==='aid.donation').length,2);
 assert.equal(bankStock(partial.state.foodBank,'rice'),120);
 const next=advance(reload(partial.state),20);
 assert.deepEqual(next.state,advance(rest,30).state);
 assert.equal(next.aidReceipts,undefined);
 assert.equal(next.state.moneyCents,'-1200');
});

test('collected ingredients must return home, be stored, cooked and consumed normally',()=>{
 let s=advance(collect(fixture({place:'food-bank'})).state,20).state;
 s=walk(s,'home');
 s=advance(run(s,{type:'activity.start',id:'domestic.store'}).state,5).state;
 s=advance(run(s,{type:'activity.start',id:'domestic.cook',quantity:4}).state,60).state;
 assert.equal(s.food.cooked,4);assert.equal(preparedPortions(s.food),4);
 s=advance(run(s,{type:'activity.start',id:'eat'}).state,25).state;
 assert.equal(s.food.eaten,1);assert.equal(preparedPortions(s.food),3);
 assert.equal(s.moneyCents,'0');assert.equal(s.food.weekSpentCents,'0');
 assert.equal(s.foodBank.given.rice,4);
 assert.deepEqual(reload(s),s);
});

test('bank conservation and visit authorization survive save validation; unsupported hybrid ingress is explicit',()=>{
 const collected=advance(collect(fixture({place:'food-bank'})).state,20).state;
 const missing=structuredClone(collected);delete missing.foodBank;
 assert.throws(()=>reload(missing),{code:'AID_BANK_REQUIRED'});
 const wrong=structuredClone(collected);wrong.foodBank.given.rice=0;
 assert.throws(()=>reload(wrong));
 const active=collect(fixture({place:'food-bank'})).state;
 const noBank=structuredClone(active);delete noBank.foodBank;
 assert.throws(()=>reload(noBank),{code:'AID_BANK_REQUIRED'});
 let s=createMinuteGame({profile:'basic',food:true,walking:true,population:true});
 s=run(s,{type:'neighborhood.enable'}).state;
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 s=run(s,{type:'foodBank.enable'}).state;
 assert.throws(()=>createHybridPlayerTransactionLab(s),{code:'HYBRID_FOOD_BANK_UNSUPPORTED'});
});

test('existing immediate-wage save keeps its policy until the bank is explicitly enabled',()=>{
 const old=createMinuteGame({profile:'basic',food:true,walking:true,place:'work',minute:480});
 const initial=loadMinuteGame(JSON.stringify(old));
 assert.deepEqual(initial,old);
 assert.equal(Object.hasOwn(initial,'foodBank'),false);
 assert.equal(Object.hasOwn(initial,'monthlyPayroll'),false);
 const active=run(initial,{type:'activity.start',id:'work',duration:30}).state;
 const worked=advance(active,15).state;
 assert.equal(Object.hasOwn(worked,'foodBank'),false);
 assert.equal(Object.hasOwn(worked,'monthlyPayroll'),false);
 assert(BigInt(worked.moneyCents)>BigInt(initial.moneyCents));
 const finished=advance(worked,15).state;
 const enabled=run(finished,{type:'foodBank.enable'}).state;
 assert.equal(enabled.moneyCents,finished.moneyCents);
 assert.equal(enabled.timeline.minute,finished.timeline.minute);
 assert.equal(Object.hasOwn(enabled,'monthlyPayroll'),false);
 assert.deepEqual(loadMinuteGame(JSON.stringify(enabled)),enabled);
});

test('the cooldown preview uses the same start-minute boundary as settlement',async()=>{
 const {foodAidCooldownRemaining}=await import('../web/domain/food-bank.mjs');
 const start=fixture({place:'food-bank'});
 assert.equal(foodAidCooldownRemaining(start.foodBank,'p',480),0);
 const after=advance(collect(start).state,20).state;
 const boundary=after.foodBank.lastVisitByActor.p+after.foodBank.rules.cooldownMinutes;
 assert.equal(foodAidCooldownRemaining(after.foodBank,'p',boundary-1),1);
 assert.equal(foodAidCooldownRemaining(after.foodBank,'p',boundary),0);
 assert.equal(foodAidCooldownRemaining(after.foodBank,'other',after.timeline.minute),0);
});

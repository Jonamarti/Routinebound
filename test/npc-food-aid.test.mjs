import test from 'node:test';
import assert from 'node:assert/strict';
import {createFoodBank,advanceFoodBank,settleFoodAidClaims,foodAidEligibility,bankStock} from '../web/domain/food-bank.mjs';
import {createNpcFood,receiveNpcFoodAid} from '../web/domain/npc-food.mjs';
import {createMinuteFood} from '../web/domain/minute-food.mjs';
import {planNpcFoodAid} from '../web/domain/npc-food-aid-plan.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,validateMinuteGame,minuteActivities} from '../web/application/minute-engine.mjs';
import {npcActor} from '../web/application/minute-population.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
function bank(minute=500,rules={}){
 return advanceFoodBank(createFoodBank({rules}).bank,minute).bank;
}
function recipient(b,aggregate=true){
 return {timeline:{minute:b.throughMinute,activity:null},place:b.place,mobility:{position:{node:b.place}},moneyCents:'0',
  food:aggregate?null:createMinuteFood(b.throughMinute),...(aggregate?{npcFood:createNpcFood(b.throughMinute)}:{})};
}
const claim=(b,actorId,actor=recipient(b))=>({actorId,actor,from:b.throughMinute-b.rules.visitMinutes,to:b.throughMinute});

test('one bank serves aggregate reserves and detailed inventory without creating money or stock',()=>{
 const b=bank(),npc=recipient(b),player=recipient(b,false),before=structuredClone({b,npc,player});
 const r=settleFoodAidClaims(b,[claim(b,'p',player),claim(b,'m',npc)]);
 assert.deepEqual({b,npc,player},before);
 assert.deepEqual(r.transfers.map(x=>x.actorId),['m','p']);assert.deepEqual(r.denials,[]);
 assert.equal(r.transfers[0].npcFood.reserve,4);assert.equal(r.transfers[0].npcFood.donated,4);
 assert.equal(r.transfers[0].npcFood.totalSpentCents,'0');assert.equal(r.transfers[0].npcFood.consumed,0);
 assert.deepEqual(r.transfers[1].food.aidReceived,{rice:4,vegetables:4});
 assert.equal(r.bank.given.rice,8);assert.equal(r.bank.given.vegetables,8);
 assert.equal(bankStock(r.bank,'rice'),52);assert.equal(r.bank.totalVisits,2);
 assert(r.transfers.every(t=>t.receipt.costCents==='0'));
});

test('simultaneous claims cannot double spend the last package and tie breaking is reproducible',()=>{
 const b=bank(500,{capacityPerProduct:4,dailyDonationPortions:4});
 const claims=[claim(b,'p',recipient(b,false)),claim(b,'m')];
 const first=settleFoodAidClaims(b,claims),second=settleFoodAidClaims(b,[...claims].reverse());
 assert.deepEqual(first,second);assert.equal(first.transfers.length,1);assert.equal(first.transfers[0].actorId,'m');
 assert.equal(first.denials[0].target,'p');assert.equal(first.denials[0].code,'AID_STOCK');
 assert.equal(bankStock(first.bank,'rice'),0);assert.equal(first.bank.totalVisits,1);
 assert.equal(bankStock(b,'rice'),4);
 assert.throws(()=>settleFoodAidClaims(b,[claims[0],claims[0]]),{code:'AID_CLAIMS'});
});

test('aggregate eligibility depends on reserves and spendable cash, not pending payroll',()=>{
 const b=bank(),a=recipient(b);
 assert.equal(foodAidEligibility(b,{...a,monthlyPayroll:{pendingCents:'100000'}}).eligible,true);
 assert.equal(foodAidEligibility(b,{...a,moneyCents:'440'}).reason,'AID_CAN_AFFORD_FOOD');
 const stocked={...a,npcFood:receiveNpcFoodAid(a.npcFood,4,500)};
 assert.equal(foodAidEligibility(b,stocked).reason,'AID_FOOD_AVAILABLE');
 const r=settleFoodAidClaims(b,[claim(b,'m',stocked)]);
 assert.equal(r.denials[0].code,'AID_FOOD_AVAILABLE');assert.deepEqual(r.bank,b);
});

test('invalid completion time or physical location aborts a batch without partial publication',()=>{
 const b=bank(),before=structuredClone(b);
 assert.throws(()=>settleFoodAidClaims(b,[claim(b,'m'),claim(b,'p',{...recipient(b,false),place:'home'})]),{code:'AID_WRONG_LOCATION'});
 assert.throws(()=>settleFoodAidClaims(b,[{...claim(b,'m'),from:499}]),{code:'AID_VISIT_TIME'});
 assert.deepEqual(b,before);
});

function world(minute=465){
 let s=createMinuteGame({profile:'basic',walking:true,food:true,population:true,minute,week:weekOf('sleep')});
 for(const [id,n] of Object.entries(s.population.actors)){
  n.week=weekOf('rest');n.moneyCents=id==='m'?'0':'45000';
 }
 s=run(s,{type:'npcFood.enable'}).state;
 s=run(s,{type:'payroll.monthly.enable'}).state;
 return run(s,{type:'foodBank.enable'}).state;
}

test('planning respects an actual walking route, opening hours and protected obligations',()=>{
 const s=world(480),a=npcActor(s,'m');
 const plan=planNpcFoodAid(s.foodBank,'m',a,minuteActivities);
 assert.deepEqual(plan,{type:'activity.start',id:'travel',destination:'food-bank',mode:'walk',duration:11});
 const working={...a,week:weekOf('work')};
 assert.equal(planNpcFoodAid(s.foodBank,'m',working,minuteActivities),null);
 const tight=world(510),t=npcActor(tight,'m');
 for(const day of t.week)day[9]='work';
 assert.equal(planNpcFoodAid(tight.foodBank,'m',t,minuteActivities),null);
 const late=world(1185),visitor=npcActor(late,'m');
 visitor.place='food-bank';visitor.mobility.position={node:'food-bank'};
 assert.equal(planNpcFoodAid(late.foodBank,'m',visitor,minuteActivities),null);
});

test('NPC autonomously walks, collects for 20 minutes, and receives exactly one package',()=>{
 const s=world(),departure=auto(s,15).state;
 const a=npcActor(departure,'m');
 assert.equal(a.timeline.activity.id,'travel');assert.equal(a.timeline.activity.destination,'food-bank');
 assert.equal(a.timeline.activity.end,491);assert.equal(a.npcFood.reserve,0);
 const arrived=auto(departure,11).state,at=npcActor(arrived,'m');
 assert.equal(at.place,'food-bank');assert.equal(at.timeline.activity.id,'aid.collect');
 assert.equal(at.timeline.activity.end,511);assert.equal(at.npcFood.reserve,0);
 const half=auto(arrived,10).state;
 assert.equal(npcActor(half,'m').npcFood.reserve,0);assert.equal(half.foodBank.totalVisits,0);
 const r=auto(reload(half),10),end=npcActor(r.state,'m');
 assert.equal(r.state.timeline.minute,511);assert.equal(end.timeline.activity,null);
 assert.equal(end.npcFood.reserve,4);assert.equal(end.npcFood.donated,4);assert.equal(end.moneyCents,'0');
 assert.equal(r.state.foodBank.totalVisits,1);assert.equal(r.state.foodBank.given.rice,4);
 assert.equal(r.aidReceipts.filter(x=>x.reason==='aid.collection').length,1);
 assert.equal(r.npcReports.m.activityMinutes['aid.collect'],10);
 assert.equal(npcActor(r.state,'f').npcFood.donated,0);
 assert.equal(r.state.food.aidReceived,undefined);
 assert.deepEqual(reload(r.state),r.state);
});

test('aid planning and collection use causal boundaries, not command chunk length',()=>{
 const s=world(),whole=auto(s,46);
 let split=s,receipts=[];
 for(const n of [7,8,4,7,3,7,10]){
  const r=auto(split,n);split=r.state;receipts.push(...(r.aidReceipts??[]));
 }
 assert.deepEqual(split,whole.state);assert.deepEqual(receipts,whole.aidReceipts);
 assert.equal(split.foodBank.totalVisits,1);assert.equal(split.timeline.minute,511);
});

test('world validation rejects unbacked aggregate donations and a missing shared bank',()=>{
 const s=auto(world(),46).state;
 const forged=structuredClone(s);
 forged.population.actors.m.npcFood=receiveNpcFoodAid(forged.population.actors.m.npcFood,1,511);
 assert.throws(()=>validateMinuteGame(forged),{code:'AID_WORLD_CONSERVATION'});
 const missing=structuredClone(s);delete missing.foodBank;
 assert.throws(()=>reload(missing),{code:'AID_BANK_REQUIRED'});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createFoodBank,advanceFoodBank,settleFoodAidClaims,foodAidEligibility,bankStock} from '../web/domain/food-bank.mjs';
import {createNpcFood,receiveNpcFoodAid} from '../web/domain/npc-food.mjs';
import {createMinuteFood,foodRules,foodQuantity} from '../web/domain/minute-food.mjs';
import {planNpcFoodAid} from '../web/domain/npc-food-aid-plan.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,validateMinuteGame,minuteActivities,advanceHybridPlayerPrefix,advanceHybridOwnedActor,stageHybridNpcAidArrivals} from '../web/application/minute-engine.mjs';
import {npcActor,advancePopulation} from '../web/application/minute-population.mjs';

import {aidActivityId,nextFoodBankBoundary} from '../web/application/food-bank-world.mjs';
import {advanceDetailedHybridAidVisitor,stageHybridFoodBankBoundary} from '../web/application/hybrid-food-bank-stage.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';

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

function race(){
 const day=foodRules.vegetableMinutes;
 let s=world(day+465);
 s.moneyCents='0';
 s.foodBank=advanceFoodBank(createFoodBank({minute:505,rules:{capacityPerProduct:8,dailyDonationPortions:4}}).bank,day+465).bank;
 assert.ok(validateMinuteGame(s));
 assert.equal(bankStock(s.foodBank,'vegetables'),8);
 assert.deepEqual(s.foodBank.lots.filter(x=>x.product==='vegetables').map(x=>[x.quantity,x.expires]),[[4,day+505],[4,day+1440]]);
 const departure=auto(s,15).state;
 const idle=departure.timeline.activity?run(departure,{type:'activity.cancel'}).state:departure;
 const walking=run(idle,{type:'activity.start',id:'travel',destination:'food-bank'}).state;
 const arrived=run(walking,{type:'advance',minutes:11}).state;
 const m=npcActor(arrived,'m');
 assert.equal(arrived.timeline.minute,day+491);
 assert.equal(m.timeline.activity.id,'aid.collect');
 const started=run(arrived,{type:'foodBank.collect'}).state;
 assert.equal(started.timeline.activity.end,m.timeline.activity.end);
 assert.equal(started.foodBank.totalVisits,0);
 const half=auto(started,10);
 assert.equal(half.state.timeline.minute,day+501);
 assert.equal(half.state.foodBank.totalVisits,0);
 assert.equal(half.aidReceipts,undefined);
 return {half,started,day};
}

test('two actual visits finishing together share the last package after spoilage; player cancellation preserves the NPC visit',()=>{
 const {half,started,day}=race();
 const saved=JSON.stringify(half.state);
 const result=auto(reload(half.state),10);
 const uninterrupted=auto(started,20);
 assert.deepEqual(result.state,uninterrupted.state);
 assert.deepEqual(result.aidReceipts,uninterrupted.aidReceipts);
 assert.deepEqual(result.aidReceipts.map(x=>[x.reason,x.minute,x.target??null,x.code??null]),[
  ['aid.expired',day+505,null,null],
  ['aid.collection',day+511,'m',null],
  ['aid.denied',day+511,'p','AID_STOCK'],
 ]);
 assert.equal(result.state.foodBank.totalVisits,1);
 assert.deepEqual(result.state.foodBank.given,{rice:4,vegetables:4});
 assert.deepEqual(result.state.foodBank.waste,{rice:0,vegetables:4});
 assert.equal(bankStock(result.state.foodBank,'vegetables'),0);
 assert.equal(npcActor(result.state,'m').npcFood.donated,4);
 assert.equal(foodQuantity(result.state.food,'bag'),0);
 assert.equal(result.state.moneyCents,'0');
 assert.equal(result.state.timeline.activity,null);
 assert.equal(JSON.stringify(half.state),saved);
 for(const id of Object.keys(result.state.population.actors))assert.equal(npcActor(result.state,id).timeline.minute,day+511);
 const canceled=run(reload(half.state),{type:'activity.cancel'}).state;
 assert.deepEqual(canceled.foodBank,half.state.foodBank);
 assert.equal(canceled.timeline.minute,day+501);
 assert.deepEqual(npcActor(canceled,'m').timeline.activity,npcActor(half.state,'m').timeline.activity);
 const afterCancel=auto(canceled,10);
 assert.deepEqual(afterCancel.aidReceipts,result.aidReceipts.slice(0,2));
 assert.deepEqual(afterCancel.state.foodBank,result.state.foodBank);
 assert.equal(JSON.stringify(half.state),saved);
});

test('shadow one pending visit frontier using isolated actor prefixes and one world settlement',()=>{
 const {half,day}=race(), w=half.state, raw=JSON.stringify(w);
 const from=w.timeline.minute, beforeBank=structuredClone(w.foodBank);
 const until=nextFoodBankBoundary(w,from+30);
 assert.equal(until,day+511);
 const {foodBank,population,relationships,encounters,npcSocial,initiative,...actor}=w;
 const m=npcActor(w,'m');
 // Standalone hybrid NPC ingress is still expected to reject a visit:
 // this test does not remove that guard or expose a new command.
 assert.equal(advanceHybridOwnedActor(m,until-from).code,'AID_BANK_REQUIRED');
 const contaminated=advanceHybridPlayerPrefix({...actor,foodBank},{type:'advance',minutes:until-from});
 assert(contaminated.ok,contaminated.code);
 assert.equal(contaminated.state.foodBank.throughMinute,from);
 assert.notEqual(contaminated.state.timeline.minute,from);
 // Therefore do not deserialise the institution into the actor prefix.
 // Stage the same actual minute kernel for all actors, then apply the
 // existing world bank transaction exactly once, exactly at the frontier.
 const r=advanceHybridPlayerPrefix(actor,{type:'advance',minutes:until-from});
 assert(r.ok,r.code);
 assert.equal(Object.hasOwn(r.state,'foodBank'),false);
 const npc=advancePopulation(population,from,r.elapsed,(a,c)=>advanceHybridPlayerPrefix(a,c));
 const prefix={...r,state:{...r.state,population:npc.population,relationships,
  ...(encounters?{encounters}:{}),...(npcSocial?{npcSocial}:{}),...(initiative?{initiative}:{})},npcReports:npc.reports};
 const bad=structuredClone(prefix);
 bad.npcReports.m.activityMinutes['aid.collect']--;
 assert.throws(()=>stageHybridFoodBankBoundary(w,bad),{code:'AID_COMPLETION_BOUNDARY'});
 assert.equal(JSON.stringify(w),raw);
 assert.deepEqual(w.foodBank,beforeBank);
 let published=w;
 const publish=fail=>{
  const staged=stageHybridFoodBankBoundary(published,prefix);
  if(fail){
   staged.state.population.actors.m.moneyCents='777';
   staged.state.foodBank.given.rice=999;
   staged.privateAidReceipts[0].reason='injected';
   throw Object.assign(new Error('late fault'),{code:'TEST_PRECOMMIT'});
  }
  published=staged.state;return staged;
 };
 const beforePrefix=JSON.stringify(prefix);
 assert.throws(()=>publish(true),{code:'TEST_PRECOMMIT'});
 assert.equal(JSON.stringify(published),raw);
 assert.equal(JSON.stringify(prefix),beforePrefix);
 const over={...prefix,elapsed:prefix.elapsed+1,state:{...prefix.state,timeline:{...prefix.state.timeline,minute:until+1}}};
 assert.throws(()=>stageHybridFoodBankBoundary(w,over),{code:'HYBRID_AID_PREFIX'});
 assert.throws(()=>stageHybridFoodBankBoundary(w,{...prefix,npcReports:{...prefix.npcReports,m:{...prefix.npcReports.m,elapsed:9}}}),{code:'HYBRID_AID_ACTOR_FRONTIER'});
 const hand=publish(false);
 const live=auto(reload(w),until-from);
 assert.deepEqual(hand.state,live.state);
 assert.deepEqual(hand.privateAidReceipts,live.aidReceipts);
 assert.deepEqual(hand.playerAidReceipts,[{reason:'aid.denied',minute:day+511,from:day+491,code:'AID_STOCK'}]);
 assert.deepEqual(published,live.state);
 const cancelNpc={...w,population:{...w.population,actors:{...w.population.actors,m:{...w.population.actors.m,activity:null}}}};
 const npcAfter=advancePopulation(cancelNpc.population,from,r.elapsed,(a,c)=>advanceHybridPlayerPrefix(a,c));
 const playerWin=stageHybridFoodBankBoundary(cancelNpc,{...prefix,state:{...prefix.state,population:npcAfter.population},npcReports:npcAfter.reports});
 assert.deepEqual(playerWin.playerAidReceipts,[{reason:'aid.collection',minute:day+511,from:day+491,
  quantities:{rice:4,vegetables:4},costCents:'0'}]);
 playerWin.playerAidReceipts[0].quantities.rice=99;
 assert.equal(playerWin.privateAidReceipts.find(e=>e.reason==='aid.collection').quantities.rice,4);
 assert.equal(playerWin.state.food.aidReceived.rice,4);
 assert.equal(JSON.stringify(w),raw);
 const withSocial=world(day+480);
 const enabled=run(withSocial,{type:'npcSocial.configure',enabled:true}).state;
 assert.throws(()=>createHybridPlayerTransactionLab(enabled),{code:'HYBRID_FOOD_BANK_UNSUPPORTED'});
 assert.throws(()=>loadHybridPlayerTransactionLab(JSON.stringify(enabled)),{code:'HYBRID_FOOD_BANK_UNSUPPORTED'});
});

test('world-selected detailed visit stages exact actor prefix, but not a compact or standalone visit',()=>{
 const {half,day}=race(), w=half.state, saved=JSON.stringify(w);
 const candidate={kind:'detailed',id:'m'};
 const earlier=advanceDetailedHybridAidVisitor(w,candidate,day+505);
 assert.equal(earlier.state.timeline.activity.id,'aid.collect');
 const separate=advanceDetailedHybridAidVisitor(w,candidate,day+511);
 const canonical=auto(reload(w),10);
 const recipient=npcActor(canonical.state,'m');
 assert.equal(separate.state.timeline.activity,null);
 assert.equal(separate.state.npcFood.donated,0);
 assert.equal(recipient.npcFood.donated,4);
 const {npcFood:stagedFood,...actual}=separate.state,{npcFood:fundedFood,...expected}=recipient;
 assert.deepEqual(actual,expected);
 assert.throws(()=>advanceDetailedHybridAidVisitor(w,{kind:'compact',id:'m'},day+511),{code:'HYBRID_AID_NO_DETAIL'});
 assert.throws(()=>advanceDetailedHybridAidVisitor(w,{...candidate,actor:npcActor(w,'m')},day+511),{code:'HYBRID_AID_NO_DETAIL'});
 assert.throws(()=>advanceDetailedHybridAidVisitor(w,candidate,day+512),{code:'HYBRID_AID_FRONTIER'});
 const noBank=structuredClone(w);delete noBank.foodBank;
 assert.throws(()=>advanceDetailedHybridAidVisitor(noBank,candidate,day+511),{code:'AID_BANK_REQUIRED'});
 assert.equal(JSON.stringify(w),saved);
});

test('experimental staged bank prefix preserves real world hydration and rejects invalid secondary on collection',()=>{
 const {half,day}=race(), w=run(reload(half.state),{type:'hydration.configure',enabled:true}).state;
 w.needs.hydration=1;
 for(const n of Object.values(w.population.actors))n.needs.hydration=1;
 assert.ok(validateMinuteGame(w));
 const raw=JSON.stringify(w), from=w.timeline.minute,to=nextFoodBankBoundary(w,day+520);
 const {foodBank,population,relationships,encounters,npcSocial,initiative,...actor}=w;
 const self=advanceHybridPlayerPrefix(actor,{type:'advance',minutes:to-from});
 const npc=advancePopulation(population,from,self.elapsed,(a,c,id)=>{
  if(id==='m')return advanceDetailedHybridAidVisitor(w,{id,kind:'detailed'},to);
  const withPolicy=advanceHybridPlayerPrefix({...a,automaticHydration:true},c);
  if(!withPolicy.ok)return withPolicy;
  const {automaticHydration,...state}=withPolicy.state;
  return {...withPolicy,state};
 });
 const stage=stageHybridFoodBankBoundary(w,{...self,state:{...self.state,population:npc.population,relationships,
  ...(encounters?{encounters}:{}),...(npcSocial?{npcSocial}:{}),...(initiative?{initiative}:{})},npcReports:npc.reports});
 const canonical=auto(reload(w),to-from);
 assert.deepEqual(stage.state,canonical.state);
 assert.deepEqual(stage.privateAidReceipts,canonical.aidReceipts);
 assert.equal(self.automaticWaterMinutes??0,0);
 assert.equal(npc.reports.m.automaticWaterMinutes??0,0);
 assert.ok(npc.reports.f.automaticWaterMinutes>0);
 assert.equal(npc.reports.f.automaticWaterMinutes,canonical.npcReports.f.automaticWaterMinutes);
 const unwired=advancePopulation(population,from,self.elapsed,(a,c)=>advanceHybridPlayerPrefix(a,c));
 assert.equal(unwired.reports.f.automaticWaterMinutes??0,0);
 assert.notEqual(npc.population.actors.f.needs.hydration,unwired.population.actors.f.needs.hydration);
 const bad=reload(w);
 bad.population.actors.m.activity.secondary={id:'water',start:from,end:from+1};
 assert.throws(()=>validateMinuteGame(bad),{code:'INVALID_SECONDARY'});
 assert.equal(JSON.stringify(w),raw);
});

test('actual indexed owner proves a preauthorized bank completion with rollback and recarga',()=>{
 const {half,day}=race();
 const w=run(reload(half.state),{type:'npcSocial.configure',enabled:true}).state;
 const raw=JSON.stringify(w);
 const open=s=>loadHybridPlayerTransactionLab(s,{experimentalOwnedAid:true});
 assert.throws(()=>loadHybridPlayerTransactionLab(raw),{code:'HYBRID_FOOD_BANK_UNSUPPORTED'});
 const owner=open(raw);
 for(const bad of [{type:'advance',minutes:0},{type:'advance',minutes:Symbol('not time')},{type:'foodBank.collect'}]){
  assert.equal(owner.executeObserved(bad).code,'HYBRID_AID_OWNED_SCOPE');
  assert.deepEqual(owner.snapshot(),w);
 }
 const rejected=owner.executeObserved({type:'advance',minutes:100});
 assert.equal(rejected.code,'HYBRID_AID_OWNED_SCOPE');
 assert.deepEqual(owner.snapshot(),w);
 let command={type:'advance',minutes:4};
 const mid=owner.executeObserved(command);
 assert(mid.ok,mid.code);assert.equal(mid.observation.minute,day+505);
 assert.deepEqual(mid.aidReceipts,[]);
 const resumed=open(owner.saveCanonical());
 const scheduling=resumed.executeObserved({type:'advance',minutes:5});
 assert(scheduling.ok,scheduling.code);assert.equal(scheduling.observation.minute,day+510);
 const checkpoint=resumed.snapshot();
 command={type:'advance',minutes:1};
 assert.throws(()=>resumed.executeObserved(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(resumed.snapshot(),checkpoint);
 const done=resumed.executeObserved(command);
 assert(done.ok,done.code);assert.equal(done.observation.minute,day+511);
 assert.deepEqual(done.aidReceipts,[{reason:'aid.denied',minute:day+511,from:day+491,code:'AID_STOCK'}]);
 assert(!Object.hasOwn(done.observation.player,'foodBank'));
 assert.equal(done.populationAdvance,undefined);
 assert.equal(done.npcReports,undefined);
 assert.deepEqual(resumed.snapshot(),auto(reload(w),10).state);
 assert.equal(JSON.stringify(w),raw);
});

test('indexed lab fails closed if a real scheduling frontier could admit another visit',()=>{
 const {half,day}=race();
 const w=run(reload(half.state),{type:'npcSocial.configure',enabled:true}).state;
 w.foodBank=advanceFoodBank(createFoodBank({minute:505,rules:{capacityPerProduct:40,dailyDonationPortions:20}}).bank,day+501).bank;
 assert.ok(validateMinuteGame(w));
 const raw=JSON.stringify(w), owner=loadHybridPlayerTransactionLab(raw,{experimentalOwnedAid:true});
 const r=owner.executeObserved({type:'advance',minutes:9});
 assert.equal(r.code,'HYBRID_AID_OWNED_SCOPE');
 assert.equal(r.elapsed,0);
 assert.equal(r.observation.minute,day+501);
 assert.equal(r.aidReceipts,undefined);
 assert.deepEqual(owner.snapshot(),w);
 assert.throws(()=>owner.fallbackCanonical({type:'hydration.configure',enabled:true}),{code:'HYBRID_AID_OWNED_SCOPE'});
 assert.deepEqual(owner.snapshot(),w);
});

test('indexed lab exposes only the player grant when Alex can collect the last portion',()=>{
 const {half,day}=race();
 const w=run(reload(half.state),{type:'npcSocial.configure',enabled:true}).state;
 w.population.actors.m.activity=null;
 // Reload the real pre-authorized visits at +510 (after its stock expiry
 // and canonical scheduling phase), then execute only the +511 closing step.
 const before=run(w,{type:'advance',minutes:9}).state;
 assert.equal(before.timeline.minute,day+510);
 assert.equal(before.timeline.activity.id,aidActivityId);
 const lab=loadHybridPlayerTransactionLab(JSON.stringify(before),{experimentalOwnedAid:true});
 const r=lab.executeObserved({type:'advance',minutes:1});
 assert(r.ok,r.code);
 assert.deepEqual(r.aidReceipts,[{reason:'aid.collection',minute:day+511,from:day+491,
  quantities:{rice:4,vegetables:4},costCents:'0'}]);
 assert.equal(r.observation.player.food.aidReceived.rice,4);
 assert(!Object.hasOwn(r.observation.player,'foodBank'));
 assert.equal(r.npcReports,undefined);
 assert.deepEqual(lab.snapshot(),run(reload(before),{type:'advance',minutes:1}).state);
});

test('actual walking arrival can authorize zero-time collection without donating or advancing',()=>{
 const departure=auto(world(),15).state;
 const {foodBank,population,relationships,encounters,npcSocial,initiative,...actor}=departure;
 const from=departure.timeline.minute;
 const frame=(minutes)=>{
  const self=advanceHybridPlayerPrefix(actor,{type:'routine.advance',minutes});
  const npc=advancePopulation(population,from,self.elapsed,(a,c)=>advanceHybridPlayerPrefix(a,c));
  return {reports:npc.reports,stage:stageHybridFoodBankBoundary(departure,{...self,state:{...self.state,population:npc.population,relationships,
   ...(encounters?{encounters}:{}),...(npcSocial?{npcSocial}:{}),...(initiative?{initiative}:{})},npcReports:npc.reports})};
 };
 const {stage:early,reports:earlyReports}=frame(10);
 assert.equal(stageHybridNpcAidArrivals(departure,early.state,earlyReports),early.state);
 assert.equal(npcActor(early.state,'m').timeline.activity.id,'travel');
 const {stage:arrived,reports}=frame(11);
 assert.equal(npcActor(arrived.state,'m').place,'food-bank');
 assert.equal(npcActor(arrived.state,'m').timeline.activity,null);
 const npcAt=npcActor(arrived.state,'m');
 assert.equal(executeMinuteCommand(npcAt,{type:'activity.start',id:aidActivityId,duration:20}).code,
  'AID_AUTHORIZATION_REQUIRED');
 const raw=JSON.stringify(arrived.state);
 assert.throws(()=>stageHybridNpcAidArrivals(departure,arrived.state,{}),{code:'HYBRID_AID_ARRIVAL_ROSTER'});
 const falseReports=structuredClone(reports);falseReports.m.walkedMeters=0;
 assert.throws(()=>stageHybridNpcAidArrivals(departure,arrived.state,falseReports),{code:'HYBRID_AID_ARRIVAL_TRAVEL'});
 assert.throws(()=>stageHybridNpcAidArrivals(arrived.state,arrived.state,reports),{code:'HYBRID_AID_ARRIVAL_FRONTIER'});
 const admitted=stageHybridNpcAidArrivals(departure,reload(arrived.state),reports);
 assert.deepEqual(admitted,auto(reload(departure),11).state);
 assert.equal(admitted.timeline.minute,491);
 assert.deepEqual(npcActor(admitted,'m').timeline.activity,{id:aidActivityId,start:491,end:511,practicePercent:0});
 assert.equal(npcActor(admitted,'m').npcFood.donated,0);
 assert.equal(admitted.foodBank.totalVisits,0);
 assert.equal(JSON.stringify(arrived.state),raw);
});

test('arrival during spoilage grants no admission or stock if the last vegetables expire',()=>{
 const day=foodRules.vegetableMinutes;
 const w=world(day+465);
 w.foodBank=advanceFoodBank(createFoodBank({minute:491,rules:{capacityPerProduct:4,dailyDonationPortions:4}}).bank,day+465).bank;
 const before=auto(w,15).state;
 assert.equal(npcActor(before,'m').timeline.activity.id,'travel');
 assert.equal(bankStock(before.foodBank,'vegetables'),4);
 const {foodBank,population,relationships,encounters,npcSocial,initiative,...actor}=before;
 const self=advanceHybridPlayerPrefix(actor,{type:'routine.advance',minutes:11});
 const npc=advancePopulation(population,before.timeline.minute,self.elapsed,(a,c)=>advanceHybridPlayerPrefix(a,c));
 const arrived=stageHybridFoodBankBoundary(before,{...self,state:{...self.state,population:npc.population,relationships,
  ...(encounters?{encounters}:{}),...(npcSocial?{npcSocial}:{}),...(initiative?{initiative}:{})},npcReports:npc.reports});
 assert.equal(npcActor(arrived.state,'m').place,'food-bank');
 const after=stageHybridNpcAidArrivals(before,arrived.state,npc.reports);
 assert.deepEqual(after,auto(reload(before),11).state);
 assert.equal(npcActor(after,'m').timeline.activity,null);
 assert.equal(after.foodBank.waste.vegetables,4);
 assert.equal(after.foodBank.totalVisits,0);
 assert.equal(npcActor(after,'m').npcFood.donated,0);
 assert.deepEqual(arrived.playerAidReceipts,[]);
});

test('arrival-only helper must stop at a fixed frontier where a resident can start a route',()=>{
 const w=world();
 const {foodBank,population,relationships,encounters,npcSocial,initiative,...actor}=w;
 const self=advanceHybridPlayerPrefix(actor,{type:'routine.advance',minutes:15});
 const npc=advancePopulation(population,w.timeline.minute,self.elapsed,(a,c)=>advanceHybridPlayerPrefix(a,c));
 const prefix=stageHybridFoodBankBoundary(w,{...self,state:{...self.state,population:npc.population,relationships,
  ...(encounters?{encounters}:{}),...(npcSocial?{npcSocial}:{}),...(initiative?{initiative}:{})},npcReports:npc.reports});
 assert.equal(prefix.state.timeline.minute,480);
 assert.notEqual(npcActor(prefix.state,'m').timeline.activity?.destination,'food-bank');
 const before=JSON.stringify(prefix.state);
 assert.throws(()=>stageHybridNpcAidArrivals(w,prefix.state,npc.reports),{code:'HYBRID_AID_FIXED_BOUNDARY'});
 assert.equal(JSON.stringify(prefix.state),before);
 const full=auto(reload(w),15).state;
 assert.equal(npcActor(full,'m').timeline.activity.destination,'food-bank');
 assert.equal(npcActor(full,'m').timeline.activity.end,491);
 assert.equal(full.foodBank.totalVisits,0);
});

test('indexed owner stages physical arrival and admission atomically, including spoilage',()=>{
 for(const spoils of [false,true]){
  const day=spoils?foodRules.vegetableMinutes:0;
  let initial=world(day+465);
  if(spoils)initial.foodBank=advanceFoodBank(createFoodBank({minute:491,rules:{capacityPerProduct:4,dailyDonationPortions:4}}).bank,day+465).bank;
  initial=run(initial,{type:'npcSocial.configure',enabled:true}).state;
  const start=auto(initial,15).state;
  assert.equal(npcActor(start,'m').timeline.activity.destination,'food-bank');
  const owner=loadHybridPlayerTransactionLab(JSON.stringify(start),{experimentalOwnedAid:true});
  const command={type:'routine.advance',minutes:11};
  assert.throws(()=>owner.executeObserved(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
  assert.deepEqual(owner.snapshot(),start);
  const completed=owner.executeObserved(command);
  assert(completed.ok,completed.code);
  assert.equal(completed.observation.minute,day+491);
  assert.deepEqual(completed.aidReceipts,[]);
  assert.equal(completed.populationAdvance,undefined);
  assert.equal(completed.observation.player.foodBank,undefined);
  const end=owner.snapshot();
  assert.equal(end.population.actors.m.activity?.id,spoils?undefined:aidActivityId);
  assert.equal(end.foodBank.totalVisits,0);
  assert.deepEqual(end,auto(reload(start),11).state);
  const restored=loadHybridPlayerTransactionLab(owner.saveCanonical(),{experimentalOwnedAid:true});
  assert.deepEqual(restored.snapshot(),end);
 }
});

test('indexed walk through completed collection conserves the last stock across a real save',()=>{
 let w=world();
 w.foodBank=advanceFoodBank(createFoodBank({rules:{capacityPerProduct:4,dailyDonationPortions:4}}).bank,465).bank;
 w=run(w,{type:'npcSocial.configure',enabled:true}).state;
 const start=auto(w,15).state;
 const load=s=>loadHybridPlayerTransactionLab(s,{experimentalOwnedAid:true});
 let owner=load(JSON.stringify(start));
 for(const [minutes,until] of [[11,491],[4,495],[15,510],[1,511]]){
  const cmd={type:'routine.advance',minutes};
  const r=owner.executeObserved(cmd);
  assert(r.ok,r.code);assert.equal(r.observation.minute,until);
  assert.deepEqual(r.aidReceipts,[]);
  if(until===491||until===510)owner=load(owner.saveCanonical());
 }
 const end=owner.snapshot(),canonical=auto(reload(start),31).state;
 assert.deepEqual(end,canonical);
 assert.equal(end.foodBank.totalVisits,1);
 assert.equal(end.population.actors.m.npcFood.donated,4);
 assert.equal(bankStock(end.foodBank,'vegetables'),0);
 assert.equal(owner.executeObserved({type:'routine.advance',minutes:1}).code,'HYBRID_AID_OWNED_SCOPE');
 assert.deepEqual(owner.snapshot(),end);
});

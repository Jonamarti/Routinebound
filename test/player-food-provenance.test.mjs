import test from 'node:test';
import assert from 'node:assert/strict';
import {
 createMinuteFood,enableMinuteFoodProvenance,planMinuteFood,receiveFoodAidLots,validateMinuteFood,forecastMinuteFood,foodRules,preparedPortions
} from '../web/domain/minute-food.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';

const day=1440;
const meal=(s,t)=>planMinuteFood(s,'eat',{},t,'home','0');
const cook=(s,t,quantity)=>planMinuteFood(s,'domestic.cook',{quantity},t,'home','0').food;
const store=(s,t)=>planMinuteFood(s,'domestic.store',{},t,'home','0').food;
const buy=(s,t,rice,vegetables)=>planMinuteFood(s,'domestic.buy',{quantities:{rice,vegetables}},t,'work','45000').food;
const donate=(s,t,n)=>receiveFoodAidLots(s,['rice','vegetables'].map(product=>({
 product,created:t,quantity:n,expires:product==='rice'?null:t+foodRules.vegetableMinutes
})),t);
const start=()=>enableMinuteFoodProvenance(createMinuteFood(480),480);
const project=result=>{const x=structuredClone(result);delete x.provenance;for(const l of x.lots){delete l.origin;delete l.origins;}return x;};
const pair=(rice,vegetables)=>({quantity:1,rice,vegetables});

test('one physically selected ingredient can come from aid and the other from purchase',()=>{
 let s=buy(start(),480,1,0);
 s=donate(s,480,1);
 s=buy(s,480,0,1);
 s=cook(store(s,485),550,2);
 assert.equal(s.eaten,0);
 assert.equal(preparedPortions(s),2);
 assert.deepEqual(s.lots.find(x=>x.product==='meal').origins,[pair('purchased','aid'),pair('aid','purchased')]);
 const first=meal(s,600);
 assert.deepEqual(first.consumedOrigins,pair('purchased','aid'));
 assert.equal(s.eaten,0);
 const restored=JSON.parse(JSON.stringify(first.food));
 assert.ok(validateMinuteFood(restored,600));
 assert.deepEqual(restored,first.food);
 assert.deepEqual(meal(restored,615).consumedOrigins,pair('aid','purchased'));
});

test('legacy lots remain unknown and marked dish splits preserve fridge/freezer order without changing physical layout',()=>{
 const old=cook(store(buy(createMinuteFood(480),480,7,7),485),550,7);
 const q=enableMinuteFoodProvenance(old,550);
 assert.deepEqual(project(q),old);
 assert.equal(q.lots.find(x=>x.product==='meal').origins[0].rice,'unknown');
 assert.equal(enableMinuteFoodProvenance(q,550),q);
 let s=buy(q,550,1,0);
 s=donate(s,550,1);
 s=buy(s,550,0,1);
 const cooked=cook(store(s,560),600,2);
 let untracked=buy(old,550,1,0);
 untracked=donate(untracked,550,1);
 untracked=buy(untracked,550,0,1);
 untracked=cook(store(untracked,560),600,2);
 assert.deepEqual(project(cooked),untracked);
 assert.deepEqual(cooked.lots.filter(l=>l.product==='meal').slice(-2).map(l=>[l.container,l.origins]),[
  ['fridge',[pair('purchased','purchased')]],['freezer',[pair('aid','aid')]]
 ]);
 let eaten=cooked;
 for(let i=0;i<7;i++){
  const result=meal(eaten,610+i);
  assert.deepEqual(result.consumedOrigins,pair('unknown','unknown'));
  eaten=result.food;
 }
 const next=meal(eaten,622);
 assert.deepEqual(next.consumedOrigins,pair('purchased','purchased'));
 assert.deepEqual(meal(next.food,647).consumedOrigins,pair('aid','aid'));
});

test('spoilage drops only the expired composition, without inventing consumption',()=>{
 let same=buy(start(),480,8,8);
 same=donate(same,480,1);
 same=cook(store(same,500),600,9);
 assert.equal(preparedPortions(same),9);
 const newer=forecastMinuteFood(same,600,600+4*day);
 assert.equal(newer.homeWaste.meal,8);
 assert.equal(newer.eaten,0);
 assert.equal(preparedPortions(newer),1);
 assert.deepEqual(meal(newer,601+4*day).consumedOrigins,pair('aid','aid'));
});

test('malformed/live impossible tags fail validation and canceling eating leaves metadata and food untouched',()=>{
 const s=cook(store(buy(start(),480,1,1),485),550,1);
 for(const change of [l=>l.origins[0].rice='aid',l=>l.origins[0].quantity=2,l=>l.origins[0].rice='unverified']){
  const broken=structuredClone(s);
  change(broken.lots.find(l=>l.product==='meal'));
  assert.throws(()=>validateMinuteFood(broken,550),{code:'FOOD_PROVENANCE'});
 }
 const world=createMinuteGame({profile:'basic',food:true,minute:550});
 world.food=s;
 const active=executeMinuteCommand(world,{type:'activity.start',id:'eat'});
 assert.ok(active.ok,active.code);
 const canceled=executeMinuteCommand(active.state,{type:'activity.cancel'});
 assert.ok(canceled.ok,canceled.code);
 assert.deepEqual(canceled.state.food,s);
 assert.equal(canceled.state.food.eaten,0);
});

test('the real bank commits a donation, and an opt-in save preserves its provenance through a meal',()=>{
 const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r;};
 const act=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
 const finish=(s)=>run(s,{type:'advance',minutes:s.timeline.activity.end-s.timeline.minute}).state;
 let s=createMinuteGame({profile:'basic',food:true,walking:true,place:'food-bank',minute:480});
 s.moneyCents='0';s.food=enableMinuteFoodProvenance(s.food,480);
 s=run(s,{type:'foodBank.enable'}).state;
 const waiting=run(s,{type:'foodBank.collect'}).state;
 assert.equal(waiting.food.aidReceived,undefined);
 s=finish(waiting);
 assert.deepEqual(s.food.aidReceived,{rice:4,vegetables:4});
 s=finish(act(s,'travel',{destination:'home'}));
 s=finish(act(s,'domestic.store'));
 s=finish(act(s,'domestic.cook',{quantity:4}));
 const restored=loadMinuteGame(JSON.stringify(s));
 assert.deepEqual(restored.food,s.food);
 const pendingMeal=act(restored,'eat');
 const result=run(pendingMeal,{type:'advance',minutes:pendingMeal.timeline.activity.end-pendingMeal.timeline.minute});
 assert.deepEqual(result.foodMovements,[{id:'eat',minute:result.state.timeline.minute,quantity:1,costCents:'0',consumedOrigins:pair('aid','aid')}]);
 const completed=result.state;
 assert.equal(completed.food.eaten,1);
 assert.deepEqual(completed.food.lots.find(x=>x.product==='meal').origins,[{quantity:3,rice:'aid',vegetables:'aid'}]);
 assert.deepEqual(loadMinuteGame(JSON.stringify(completed)),completed);
});

test('only committed tracked eating reports selected ingredients, also through the owned projection',()=>{
 const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r;};
 let world=createMinuteGame({profile:'basic',food:true,walking:true,population:true,minute:600});
 world=run(world,{type:'neighborhood.enable'}).state;
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 const prep=food=>cook(store(buy(food,480,1,1),485),550,1);
 world.food=prep(start());
 const owned=createHybridPlayerTransactionLab(world);
 const tracked=run(world,{type:'activity.start',id:'eat'});
 const minutes=tracked.state.timeline.activity.end-600;
 const command={type:'advance',minutes};
 assert.deepEqual(tracked.foodMovements,[]);
 assert.deepEqual(run(tracked.state,{type:'activity.cancel'}).foodMovements,[]);
 const expected=[{id:'eat',minute:600+minutes,quantity:1,costCents:'0',consumedOrigins:pair('purchased','purchased')}];
 const started=owned.executeObserved({type:'activity.start',id:'eat'});
 assert(started.ok,started.code);
 assert.throws(()=>owned.executeObserved(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.equal(owned.observe().minute,600);
 const result=owned.executeObserved(command);
 assert(result.ok,result.code);
 assert.deepEqual(result.foodMovements,expected);
 assert.equal(Object.hasOwn(result,'populationAdvance'),false);
 assert.deepEqual(run(tracked.state,command).foodMovements,expected);
 const legacy={...world,food:prep(createMinuteFood(480))};
 const base=run(run(legacy,{type:'activity.start',id:'eat'}).state,command);
 assert.deepEqual(base.foodMovements,expected.map(({consumedOrigins,...rest})=>rest));
});

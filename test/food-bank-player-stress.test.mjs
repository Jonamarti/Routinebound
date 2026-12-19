import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPilotWorld} from '../web/application/hybrid-pilot-session.mjs';
import {executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {foodQuantity,preparedPortionsAt} from '../web/domain/minute-food.mjs';
import {bankStock} from '../web/domain/food-bank.mjs';

const options={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,cacheOwnedValidation:true};
function stress(){
 let s=createHybridPilotWorld(100);
 const ids=activePopulationIds(s.population);
 assert.equal(ids.length,100);
 s.moneyCents='0';
 for(const [i,id] of ids.entries())if(i%10===0)s.population.actors[id].moneyCents='0';
 for(const type of ['npcFood.enable','foodBank.enable']){
  const r=executeMinuteCommand(s,{type});assert(r.ok,r.code);s=r.state;
 }
 return s;
}

function simulate({mode,collect}){
 let world=stress(), owner=mode==='hybrid'?createHybridPlayerTransactionLab(world,options):null;
 if(owner)owner.reconcilePlayerDetail();
 const receipts=[],facts=[];
 function exec(command){
  const r=owner?owner.execute(command):executeMinuteCommand(world,command);
  assert(r.ok,`${mode} ${world.timeline.minute} ${command.type} ${r.code}`);
  world=r.state;
  if(owner)owner.reconcilePlayerDetail();
  receipts.push(...(r.aidReceipts??[]).filter(x=>x.target==='p'));
 }
 const time=()=>world.timeline.minute;
 function act(id,options={},ticks=null){
  assert.equal(world.timeline.activity,null,'no implicit activity cancellation');
  const start=time();
  exec({type:'activity.start',id,...options});
  finish(ticks??world.timeline.activity.end-start);
 }
 function finish(ticks){
  const start=time();exec({type:'advance',minutes:ticks});
  assert.equal(time(),start+ticks,'no forced time or skipped activity');
 }
 function checkpoint(){
  const raw=owner?owner.saveCanonical():JSON.stringify(world);
  const loaded=loadMinuteGame(raw);assert.deepEqual(loaded,world);
  if(owner){
   owner=loadHybridPlayerTransactionLab(raw,options);
   assert.deepEqual(owner.snapshot(),loaded);owner.reconcilePlayerDetail();
  }
  world=loaded;
 }
 function snapshot(label){
  const b=world.foodBank, f=world.food;
  const x={label,minute:time(),place:world.place,cash:world.moneyCents,
   rice:bankStock(b,'rice'),vegetables:bankStock(b,'vegetables'),given:{...b.given},
   visits:b.totalVisits, bag:foodQuantity(f,'bag'),
   cooked:f.cooked,eaten:f.eaten,prepared:preparedPortionsAt(f,time()),
   satiety:world.needs.satiety,weekSpentCents:f.weekSpentCents};
  facts.push(x);
  return x;
 }

 exec({type:'routine.advance',minutes:480});assert.equal(time(),480);
 act('travel',{destination:'food-bank'});
 const arrived=snapshot('at bank');
 assert.equal(arrived.place,'food-bank'); assert.equal(arrived.bag,0); assert.equal(arrived.cash,'0');
 if(collect){
  exec({type:'foodBank.collect'});
  assert.equal(world.timeline.activity.id,'aid.collect');
  finish(10);checkpoint();finish(10);
 } else act('rest',{duration:20},20);
 const done=snapshot('after queue');
 assert.equal(done.minute,arrived.minute+20);
 // Other residents are really queueing in this fixture too.
 assert.equal(arrived.rice-done.rice,done.given.rice-arrived.given.rice);
 assert.equal(arrived.vegetables-done.vegetables,done.given.vegetables-arrived.given.vegetables);
 assert.equal(receipts.filter(x=>x.reason==='aid.collection').length,collect?1:0);
 assert.equal(done.bag,collect?8:0);
 assert.equal(done.cash,'0');

 act('travel',{destination:'home'});
 if(collect){
  act('domestic.store',{},5);
  act('domestic.cook',{quantity:4},60);
 } else {act('rest',{duration:5},5);act('rest',{duration:60},60);}
 const beforeMeal=snapshot('before meal');
 assert.equal(beforeMeal.place,'home');
 assert.equal(beforeMeal.prepared,collect?4:0);
 if(collect)act('eat',{},25);
 else act('rest',{duration:25},25);
 const final=snapshot('after meal');
 assert.equal(final.eaten-beforeMeal.eaten,collect?1:0);
 assert.equal(final.prepared,collect?3:0);
 assert.equal(final.cash,'0');assert.equal(final.weekSpentCents,'0');
 assert.equal(receipts.filter(x=>x.reason==='aid.collection').length,collect?1:0);
 if(collect)assert(final.satiety>beforeMeal.satiety,'actual portion restores satiety');
 return {facts,receipts};
}

test('with 100 NPC in the stress opening, Alex can walk to the bank, reload mid-visit, bring food home and eat',()=>{
 const control=simulate({mode:'granular',collect:false});
 const aid=simulate({mode:'granular',collect:true});
 assert.deepEqual(aid.facts.map(x=>x.minute),control.facts.map(x=>x.minute));
 assert.deepEqual(aid.facts[0],control.facts[0]);
 assert.equal(control.facts[1].visits>0,true,'NPCs also receive aid in the comparison');
 assert.equal(aid.facts[1].visits-control.facts[1].visits,1);
 assert.equal(control.facts[1].rice-aid.facts[1].rice,4);
 assert.equal(control.facts[1].vegetables-aid.facts[1].vegetables,4);
 assert.deepEqual(simulate({mode:'hybrid',collect:false}),control);
 assert.deepEqual(simulate({mode:'hybrid',collect:true}),aid);
});

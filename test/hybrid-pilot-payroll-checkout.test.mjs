import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {createHybridPilotSession,hybridPilotSaveKey} from '../web/application/hybrid-pilot-session.mjs';
import {foodQuantity} from '../web/domain/minute-food.mjs';

const ordinary='routinebound-minute-lab-v2';
const buy={type:'activity.start',id:'domestic.buy',quantities:{rice:1,vegetables:1}};
const advance=minutes=>({type:'advance',minutes});
const week=()=>Array.from({length:7},()=>Array(24).fill('rest'));
const canonical=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const owned=(s,c)=>{const r=s.execute(c);assert(r.ok,r.code+': '+r.error);return r;};
const money=r=>r.receipts.map(e=>[e.reason,e.minute,e.deltaCents]);

function fixture(payDay=2){
 let s=createMinuteGame({profile:'basic',food:true,walking:true,population:true,place:'work',minute:1350,week:week()});
 s.moneyCents='220';
 s=canonical(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors))n.week=week();
 s=canonical(s,{type:'npcSocial.configure',enabled:true}).state;
 s=canonical(s,{type:'payroll.monthly.enable',payDay}).state;
 const shift=canonical(canonical(s,{type:'activity.start',id:'work',duration:80}).state,advance(80));
 assert.equal(shift.paid,80);
 assert.equal(shift.state.timeline.minute,1430);
 assert.equal(shift.state.monthlyPayroll.pendingCents,'1200');
 assert.equal(shift.state.moneyCents,'220');
 assert.equal(activePopulationIds(shift.state.population).length,4);
 return shift.state;
}

function install(world){
 const values=new Map([[hybridPilotSaveKey,JSON.stringify(world)],[ordinary,'sentinel-normal-save']]);
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 const open=()=>createHybridPilotSession({storage});
 const snapshot=()=>loadMinuteGame(values.get(hybridPilotSaveKey));
 return {open,storage,snapshot};
}

test('hybrid pilot checkout settles the existing monthly wage once across a save after the midnight settlement',()=>{
 const original=fixture(),storage=install(original);
 const pilot=storage.open();
 assert.equal(pilot.view().ready,true);
 const started=owned(pilot,buy);
 assert(!Object.hasOwn(started,'npcReports')&&!Object.hasOwn(started,'state'));
 const mid=owned(pilot,advance(10));
 assert.deepEqual(money(mid),[['payroll.payment',1440,'1200'],['daily.housing',undefined,'-1200']]);
 assert.equal(mid.observation.minute,1440);
 assert(pilot.save().ok);
 const halfway=storage.snapshot();
 assert.equal(halfway.monthlyPayroll.pendingCents,'0');
 assert.equal(halfway.moneyCents,'220');
 assert.equal(halfway.timeline.activity.id,'domestic.buy');
 assert.equal(foodQuantity(halfway.food,'bag'),0);
 assert.equal(storage.storage.getItem(ordinary),'sentinel-normal-save');

 const resumed=storage.open();
 const actual=owned(resumed,advance(10));
 assert.deepEqual(money(actual),[['inventory.purchase',undefined,'-220']]);
 assert(resumed.save().ok);
 const finished=storage.snapshot();
 assert.equal(finished.timeline.minute,1450);
 assert.equal(finished.monthlyPayroll.lastReceipt.amountCents,'1200');
 assert.equal(finished.monthlyPayroll.lastReceipt.payMinute,1440);
 assert.equal(finished.moneyCents,'0');
 assert.equal(foodQuantity(finished.food,'bag'),2);
 for(const id of activePopulationIds(finished.population)){
  const npc=npcActor(finished,id);
  assert.equal(npc.timeline.minute,1450);
  assert.equal(npc.monthlyPayroll.lastReceipt.payMinute,1440);
  assert.equal(npc.monthlyPayroll.lastReceipt.amountCents,'0');
 }

 const comparison=install(original), uninterrupted=comparison.open();
 owned(uninterrupted,buy);
 owned(uninterrupted,advance(10));
 owned(uninterrupted,advance(10));
 assert(uninterrupted.save().ok);
 assert.deepEqual(comparison.snapshot(),finished);

 const granular=canonical(canonical(original,buy).state,advance(20)).state;
 assert.deepEqual([finished.timeline,finished.food,finished.monthlyPayroll,finished.moneyCents],
  [granular.timeline,granular.food,granular.monthlyPayroll,granular.moneyCents]);
});
test('hybrid pilot cannot spend a later wage and preserves both saved bytes and world on denial',()=>{
 const original=fixture(3),storage=install(original),pilot=storage.open();
 const before=storage.storage.getItem(hybridPilotSaveKey);
 const attempt=pilot.execute(buy);
 assert.equal(attempt.ok,false);
 assert.equal(attempt.code,'INSUFFICIENT_FUNDS');
 assert.equal(attempt.elapsed,0);
 assert.equal(storage.storage.getItem(hybridPilotSaveKey),before);
 assert.equal(storage.storage.getItem(ordinary),'sentinel-normal-save');
 assert(pilot.save().ok);
 const after=storage.snapshot();
 assert.deepEqual([after.timeline,after.food,after.monthlyPayroll,after.moneyCents],
  [original.timeline,original.food,original.monthlyPayroll,original.moneyCents]);
});

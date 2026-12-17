import test from 'node:test';
import assert from 'node:assert/strict';
import {stagePopulationBoundary} from '../web/application/population-boundary.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,measureNpcExecution} from '../web/application/minute-engine.mjs';
import {advancePopulation,activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {npcDetailPlan} from '../web/application/npc-detail.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reload=s=>loadMinuteGame(JSON.stringify(s));
const prefix=(world,elapsed)=>({ok:true,elapsed,state:{timeline:{minute:world.timeline.minute+elapsed}}});
const clockAndLedger=(before,r)=>{
 const ids=activePopulationIds(before.population);
 assert.equal(r.state.timeline.minute-before.timeline.minute,r.elapsed);
 assert.deepEqual(Object.keys(r.npcReports),ids);
 for(const id of ids){
  const report=r.npcReports[id],actor=npcActor(r.state,id);
  assert.equal(actor.timeline.minute,r.state.timeline.minute);
  assert.equal(report.elapsed,r.elapsed);
  assert.equal(Object.values(report.activityMinutes).reduce((a,b)=>a+b,0),r.elapsed);
  assert.equal(report.receipts.reduce((n,x)=>n+BigInt(x.deltaCents),0n),BigInt(actor.moneyCents)-BigInt(before.population.actors[id].moneyCents));
 }
 assert.equal(r.receipts.reduce((n,x)=>n+BigInt(x.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(before.moneyCents));
};
test('population stage rejects inconsistent clocks and failed player drafts before dispatch, and zero elapsed does not dispatch',()=>{
 const world=benchmarkWorld({npcs:4}),before=structuredClone(world);
 const dispatch=()=>assert.fail('unexpected NPC dispatch');
 const metrics={worldSlices:0,detailPlans:0};
 for(const result of [
  {...prefix(world,1),elapsed:2},
  {...prefix(world,1),ok:false},
  prefix(world,-1),prefix(world,10081),
  {...prefix(world,1),state:{timeline:{minute:NaN}}}
 ])assert.throws(()=>stagePopulationBoundary(world,result,dispatch,null,metrics),{code:'INVALID_WORLD_POPULATION_BOUNDARY'});
 assert.deepEqual(metrics,{worldSlices:0,detailPlans:0});
 assert.deepEqual(stagePopulationBoundary(world,prefix(world,0),dispatch,null,metrics),{population:world.population,reports:{}});
 assert.deepEqual(metrics,{worldSlices:1,detailPlans:0});
 assert.deepEqual(world,before);
});
test('staged canonical dispatch retains stable membership, detail classification, scope and exact output at 4/10/100 NPC',()=>{
 for(const npcs of [4,10,100]){
  const world=benchmarkWorld({npcs,studentJobs:npcs===100}),before=structuredClone(world);
  const remote=new Set(npcDetailPlan(world).lod1);
  for(const minutes of [1,5,15,17]){
   // No shared encounters in this fresh fixture. The same standalone
   // canonical actor adapter is used on both sides of this seam test.
   const expected=advancePopulation(world.population,world.timeline.minute,minutes,(actor,cmd)=>run(actor,cmd));
   const metrics={worldSlices:0,detailPlans:0},scope={};
   let calls=0;
   const actual=stagePopulationBoundary(world,prefix(world,minutes),(actor,cmd,hydration,isRemote,draft,m)=>{
    assert.equal(hydration,true);assert.equal(draft,scope);assert.equal(m,metrics);
    const id=Object.keys(world.population.actors)[calls++];
    // Initial midnight fixture needs exactly one routine dispatch per actor.
    assert.equal(isRemote,minutes>1&&remote.has(id));
    return run(actor,cmd);
   },scope,metrics);
   assert.equal(calls,npcs);
   assert.deepEqual(actual,expected);
   assert.deepEqual(metrics,{worldSlices:1,detailPlans:minutes>1?1:0});
   assert.deepEqual(world,before);
  }
 }
});
test('failed later NPC dispatch does not publish an earlier successful actor draft',()=>{
 const world=benchmarkWorld({npcs:4}),before=structuredClone(world);
 let calls=0;
 assert.throws(()=>stagePopulationBoundary(world,prefix(world,5),(actor,cmd)=>{
  if(++calls===2)return {ok:false,code:'TEST_FAILURE'};
  return run(actor,cmd);
 }),{code:'NPC_ADVANCE_FAILED:f:TEST_FAILURE'});
 assert.equal(calls,2);
 assert.deepEqual(world,before);
});
test('actual world advance ends a short player activity before a requested social boundary',()=>{
 const world=benchmarkWorld({npcs:10,social:true});
 const started=run(world,{type:'activity.start',id:'rest',duration:5}).state;
 const before=structuredClone(started);
 const {result:r,metrics}=measureNpcExecution(started,{type:'advance',minutes:17});
 assert.ok(r.ok,r.code+': '+r.error);
 assert.equal(r.elapsed,5);
 assert.equal(r.state.timeline.activity,null);
 assert.equal(metrics.worldSlices,1);
 clockAndLedger(started,r);
 assert.deepEqual(reload(r.state),r.state);
 assert.deepEqual(started,before);
});
test('actual player event pauses the full population at its committed prefix and stays paused across reload',()=>{
 let world=createMinuteGame({profile:'full',minute:600,place:'school',walking:true,population:true});
 for(const type of ['neighborhood.enable','neighborhood.generate'])world=run(world,{type}).state;
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 world.skills.coding=4.99;world.memory.coding=4.99;
 const started=run(world,{type:'activity.start',id:'study',duration:60}).state;
 const r=run(started,{type:'advance',minutes:60});
 assert.equal(r.code,'EVENT_PENDING');
 assert.ok(r.elapsed>0&&r.elapsed<60);
 clockAndLedger(started,r);
 const paused=run(reload(r.state),{type:'routine.advance',minutes:17});
 assert.equal(paused.elapsed,0);assert.deepEqual(paused.npcReports,{});
 assert.deepEqual(paused.state.population,r.state.population);
 const declined=run(paused.state,{type:'event.resolve',accept:false});
 assert.equal(declined.elapsed,0);assert.deepEqual(declined.state.population,r.state.population);
});

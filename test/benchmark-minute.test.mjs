import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmarkWorld,benchmarkAdvance,benchmarkIntegrated,independentActorFixture,benchmarkIndependent} from '../scripts/benchmark-minute.mjs';
import {loadMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';

test('benchmark fixtures count real integrated actors and enable only requested social simulation',()=>{
 for(const npcs of [0,2,4]){
  const state=benchmarkWorld({npcs,social:npcs===4});
  assert.equal(activePopulationIds(state.population).length,npcs);
  assert.equal(!!state.npcSocial?.enabled,npcs===4);
  assert.equal(state.timeline.minute,0);
  assert.equal(state.automaticHydration,true);
  assert.ok(state.food);
  assert.deepEqual(loadMinuteGame(JSON.stringify(state)),state);
 }
 assert.throws(()=>benchmarkWorld({npcs:32}));
});
test('integrated benchmark checks actual elapsed minutes, player and NPC receipts, and stable full-result digest',()=>{
 const options={npcs:4,social:true,minutes:120,repeats:1,componentIterations:3};
 const a=benchmarkIntegrated(options),b=benchmarkIntegrated(options);
 assert.equal(a.actors,5);assert.equal(a.actorMinutes,600);
 assert.equal(a.fingerprint,b.fingerprint);assert.equal(a.saveBytes,b.saveBytes);
 assert.match(a.fingerprint,/^[0-9a-f]{64}$/);
 for(const key of ['validation','clone','serialization','load']){
  assert.ok(Number.isFinite(a[key].medianMs)&&a[key].medianMs>=0);
 }
 assert.ok(Number.isFinite(a.advanceMs)&&a.advanceMs>=0);
});
test('independent benchmark exercises real actor states without fabricating a large integrated population',()=>{
 const states=independentActorFixture(8);
 assert.equal(states.length,8);
 for(const s of states){assert.equal(s.population,undefined);assert.equal(s.automaticHydration,true);assert.ok(s.mobility);}
 assert.notEqual(states[0],states[4]);assert.deepEqual(states[0],states[4]);
 const result=benchmarkIndependent({count:8,minutes:60,repeats:1});
 assert.equal(result.scenario,'independent');assert.equal(result.actorMinutes,480);
 assert.match(result.fingerprint,/^[0-9a-f]{64}$/);
 assert.throws(()=>independentActorFixture(0));
});
test('benchmark advances preserve immutable input and reject invalid or partially completed intervals',()=>{
 const initial=benchmarkWorld({npcs:4,social:true}),snapshot=structuredClone(initial);
 const r=benchmarkAdvance(initial,120);
 assert.deepEqual(initial,snapshot);
 assert.equal(r.state.timeline.minute,120);
 assert.throws(()=>benchmarkAdvance(initial,0));
 const broken=structuredClone(initial);broken.population.actors.n1.needs.health=-1;
 const failed=executeMinuteCommand(broken,{type:'routine.advance',minutes:60});
 assert.equal(failed.ok,false);assert.equal(failed.state,broken);assert.equal(failed.elapsed,0);
});

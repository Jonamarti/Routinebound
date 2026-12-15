import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,measureNpcSleepDeferral,loadMinuteGame,minuteActivities} from '../web/application/minute-engine.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {createNpcSleepScope} from '../web/application/npc-sleep-scope.mjs';
import {npcActor,replaceNpcActor} from '../web/application/minute-population.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
const advance=minutes=>({type:'routine.advance',minutes});
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r.state;};
const metrics=()=>({populationRequests:0,actualActorCalls:0,starts:0,batches:0,flushes:0,peakPending:0});
function exact(initial,command){
 const before=structuredClone(initial),expected=executeMinuteCommand(initial,command);
 const {result,metrics:m}=measureNpcSleepDeferral(initial,command);
 assert.deepEqual(result,expected);
 assert.equal(JSON.stringify(result),JSON.stringify(expected));
 assert.deepEqual(initial,before);
 if(result.ok){
  assert.deepEqual(loadMinuteGame(JSON.stringify(result.state)),result.state);
  assert.equal(m.fallbackCommands,0);
  assert.equal(m.starts,m.batches+m.flushes);
  assert.equal(m.populationRequests-m.actualActorCalls,m.batches);
 }
 return {result,metrics:m};
}
test('real opt-in sleep deferral avoids actual actor engine dispatches and preserves the full 100-NPC social day',()=>{
 const initial=benchmarkWorld({npcs:100,social:true,studentJobs:true});
 const {result,metrics:m}=exact(initial,advance(1440));
 assert(result.ok,result.code);assert(m.enabled);assert(m.batches>0);
 assert(m.peakPending>0);assert(m.actualActorCalls<m.populationRequests);
 assert.equal(m.populationRequests,9600);
 const snapshot=structuredClone(initial);
 // No private anchors or mutable record references escape into public input.
 result.state.population.actors.m.log.push('only output');
 result.state.population.actors.m.needs.health=0;
 assert.deepEqual(initial,snapshot);
 console.log('SLEEP_DEFERRAL_RUNTIME '+JSON.stringify(m));
});
test('opt-in scope is disabled for non-social, initiative and nonroutine commands',()=>{
 const noSocial=benchmarkWorld({npcs:10});
 assert.equal(exact(noSocial,advance(60)).metrics.enabled,false);
 const social=benchmarkWorld({npcs:10,social:true});
 const initiative=run(social,{type:'initiative.configure',enabled:true,duringActivities:true});
 assert.equal(exact(initiative,advance(60)).metrics.enabled,false);
 assert.equal(exact(social,{type:'advance',minutes:60}).metrics.enabled,false);
 assert.equal(exact(social,advance(15)).metrics.enabled,false);
});
test('sleep lease flushes to exact state before a local or short slice and before public output',()=>{
 let world=benchmarkWorld({npcs:2,social:true}),a=npcActor(world,'m');
 a=run(a,{type:'activity.start',id:'sleep',duration:120});
 world={...world,population:replaceNpcActor(world.population,'m',a)};
 const m=metrics(),scope=createNpcSleepScope({catalog:minuteActivities,end:120,canDefer:()=>true,
  metrics:m,execute:(actor,cmd)=>executeMinuteCommand(actor,cmd)});
 const first=scope.advance(a,advance(15),'m',true);
 assert.equal(scope.pending,1);assert.equal(m.actualActorCalls,0);
 const local=scope.advance(first.state,advance(7),'m',false);
 assert.equal(scope.pending,0);assert.deepEqual(local.state,run(a,advance(22)));
 assert.equal(m.flushes,1);assert.equal(m.actualActorCalls,2);
 const second=scope.advance(a,advance(15),'m',true);
 const projected={...world,timeline:{...world.timeline,minute:15},population:replaceNpcActor(world.population,'m',second.state)};
 scope.assertPrivateWorld(projected);
 const flushed=scope.flushWorld(projected);
 assert.equal(scope.pending,0);assert.deepEqual(npcActor(flushed,'m'),run(a,advance(15)));
 assert.equal(m.starts,2);assert.equal(m.flushes,2);
 const altered={...minuteActivities,sleep:{...minuteActivities.sleep,energy:11}};
 const rejected=createNpcSleepScope({catalog:altered,end:120,canDefer:()=>true,metrics:metrics(),execute:(actor,cmd)=>executeMinuteCommand(actor,cmd)});
 assert.deepEqual(rejected.advance(a,advance(15),'m',true).state,run(a,advance(15)));
 assert.equal(rejected.pending,0);
});
test('partial/reloaded advances and late failure preserve exact public state, reports and rollback',()=>{
 let state=benchmarkWorld({npcs:25,social:true,studentJobs:true});
 for(const minutes of [47,173,381,839]){
  const {result}=exact(state,advance(minutes));assert(result.ok,result.code);
  state=loadMinuteGame(JSON.stringify(result.state));
 }
 const week=id=>Array.from({length:7},()=>Array(24).fill(id));
 let bad=createMinuteGame({profile:'learning',walking:true,population:true,minute:600,place:'work',week:week('rest')});
 const actor=bad.population.actors.m;actor.week=week('work');actor.place='work';actor.mobility.position={node:'work'};
 actor.moneyCents=(BigInt(maxMoneyCents)-300n).toString();
 bad=run(bad,{type:'npcSocial.configure',enabled:true});
 const {result,metrics:m}=exact(bad,advance(60));
 assert.equal(result.ok,false);assert.equal(result.state,bad);assert.match(result.code,/NPC_ADVANCE_FAILED:m:MONEY_OVERFLOW/);
 assert.equal(m.fallbackCommands,1);
});

test('packed sleep view verification rejects changed fields, replaced activities, missing records and wrong observation time',()=>{
 const world=benchmarkWorld({npcs:2,social:true});
 const actor=run(npcActor(world,'m'),{type:'activity.start',id:'sleep',duration:120});
 const m=metrics(),scope=createNpcSleepScope({catalog:minuteActivities,end:120,canDefer:()=>true,
  metrics:m,execute:(a,cmd)=>executeMinuteCommand(a,cmd)});
 const first=scope.advance(actor,advance(15),'m',true);
 const projected={...world,timeline:{...world.timeline,minute:15},population:replaceNpcActor(world.population,'m',first.state)};
 scope.assertPrivateWorld(projected);
 const record=projected.population.actors.m;
 const changed=patch=>({...projected,population:{...projected.population,actors:{...projected.population.actors,m:{...record,...patch}}}});
 for(const patch of [{moneyCents:'1'},{activity:{...record.activity}},{needs:{...record.needs}},{extra:1}]){
  assert.throws(()=>scope.assertPrivateWorld(changed(patch)),/NPC_SLEEP_SCOPE:unexpected private view/);
 }
 const missing={...projected,population:{...projected.population,actors:{...projected.population.actors}}};
 delete missing.population.actors.m;
 assert.throws(()=>scope.assertPrivateWorld(missing),/NPC_SLEEP_SCOPE:unexpected private view/);
 assert.throws(()=>scope.assertPrivateWorld({...projected,timeline:{...projected.timeline,minute:16}}),/NPC_SLEEP_SCOPE:unexpected private view/);
 const removed={...record};delete removed.log;removed.replacement=record.log;
 const wrongKeys={...projected,population:{...projected.population,actors:{...projected.population.actors,m:removed}}};
 assert.throws(()=>scope.assertPrivateWorld(wrongKeys),/NPC_SLEEP_SCOPE:unexpected private view/);
 assert.equal(scope.pending,1);scope.assertPrivateWorld(projected);
 assert.deepEqual(npcActor(scope.flushWorld(projected),'m'),run(actor,advance(15)));
});

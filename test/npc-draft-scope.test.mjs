import test from 'node:test';
import assert from 'node:assert/strict';
import {createNpcDraftScope} from '../web/application/npc-draft-scope.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {npcActor,activePopulationIds} from '../web/application/minute-population.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reload=s=>loadMinuteGame(JSON.stringify(s));
const advance={type:'routine.advance',minutes:15};
const fixture=()=>npcActor(benchmarkWorld({npcs:2}), 'm');
function nodes(root){
 const out=new Set(),pending=[root];
 while(pending.length){
  const n=pending.pop();
  if(n===null||typeof n!=='object'||out.has(n))continue;
  out.add(n);
  for(const x of Object.values(n))if(x!==null&&typeof x==='object')pending.push(x);
 }
 return out;
}
function detached(a,b){
 const left=nodes(a);
 for(const n of nodes(b))assert(!left.has(n),'Mutable reference shared with another snapshot');
}
test('first NPC draft clones everything; subsequent read-only-week drafts reuse only that private week',()=>{
 const original=fixture(),scope=createNpcDraftScope();
 const a=scope(original,advance);
 assert.deepEqual(a,structuredClone(original));detached(original,a);
 assert.equal(JSON.stringify(a),JSON.stringify(original));
 const b=scope(a,advance);
 assert.deepEqual(b,structuredClone(a));assert.equal(JSON.stringify(b),JSON.stringify(a));
 assert.equal(b.week,a.week);assert.equal(b.week[0],a.week[0]);
 const {week:aw,...restA}=a,{week:bw,...restB}=b;
 detached(restA,restB);
 b.needs.health=0;b.log.push('private draft');
 assert.notEqual(a.needs.health,b.needs.health);assert(!a.log.includes('private draft'));
 assert.deepEqual(original,fixture());
});
test('a fresh public transaction scope always detaches previously owned weeks',()=>{
 const original=fixture(),scope=createNpcDraftScope(),next=createNpcDraftScope();
 const a=scope(original,advance),b=scope(a,advance),c=next(b,advance);
 assert.equal(a.week,b.week);detached(b,c);
 c.week[0][0]='rest';assert.notEqual(c.week[0][0],b.week[0][0]);
 b.week[0][1]='rest';assert.notEqual(b.week[0][1],c.week[0][1]);
});
test('unusual clone graphs preserve native alias, extra property, cycle and nonplain semantics without agenda reuse',()=>{
 for(const edit of [
  a=>{a.extra={week:a.week,day:a.week[2]};},
  a=>{a.week.note={value:1};},
  a=>{a.week[3].note={value:2};},
  a=>{a.extra={};a.extra.self=a.extra;},
  a=>{a.extra=new Map([['week',a.week]]);},
  a=>{a.extra={a:{}};a.extra.b=a.extra.a;},
  a=>{a.extra=new Date('2030-01-01');},
  a=>{a.extra=a;}
 ]){
  const input=fixture();edit(input);
  const scope=createNpcDraftScope(),a=scope(input,advance),b=scope(a,advance);
  assert.deepEqual(a,structuredClone(input));assert.deepEqual(b,structuredClone(a));
  assert.notEqual(a.week,b.week);
  if(a.extra?.week===a.week)assert.equal(b.extra.week,b.week);
  if(a.extra?.day===a.week[2])assert.equal(b.extra.day,b.week[2]);
  if(a.extra instanceof Map)assert.equal(b.extra.get('week'),b.week);
  if(a.extra===a)assert.equal(b.extra,b);
 }
});
test('agenda-editing or unknown commands never share a draft week even if it is already owned',()=>{
 const input=fixture(),scope=createNpcDraftScope(),a=scope(input,advance);
 for(const type of ['routine.set','routine.copyWorkdays','routine.restore','unrecognized']){
  const b=scope(a,{type});detached(a,b);b.week[0][0]='rest';
  assert.notEqual(a.week[0][0],b.week[0][0]);
  const c=scope(b,advance);assert.notEqual(c.week,b.week);
 }
});
test('public 50-NPC advances detach every NPC record and independent branches in both directions',()=>{
 const initial=benchmarkWorld({npcs:50,studentJobs:true,social:true}),snapshot=structuredClone(initial);
 const a=benchmarkAdvance(initial,1440),b=benchmarkAdvance(initial,1440);
 assert.deepEqual(a,b);assert.deepEqual(initial,snapshot);
 detached(initial.population.actors,a.state.population.actors);
 detached(a.state.population.actors,b.state.population.actors);
 const ids=activePopulationIds(initial.population);
 assert.equal(ids.length,50);
 for(const id of ids){
  const before=initial.population.actors[id],after=a.state.population.actors[id];
  assert.notEqual(before.week,after.week);
  after.week[0][0]='rest';after.log.push('only output');after.needs.health=0;
  before.week[0][1]='rest';before.log.push('only input');
 }
 assert.deepEqual(b.state,benchmarkAdvance(snapshot,1440).state);
 assert.equal(b.state.population.actors.m.week[0][0],'sleep');
 assert.equal(a.state.population.actors.m.week[0][1],'sleep');
 assert.equal(initial.population.actors.m.week[0][0],'sleep');
 assert(!initial.population.actors.m.log.includes('only output'));
 assert(!a.state.population.actors.m.log.includes('only input'));
});
test('real multi-slice NPC reservations and replay preserve exact state and ordered receipts across saved boundaries',()=>{
 const initial=benchmarkWorld({npcs:50,studentJobs:true,social:true});
 const full=benchmarkAdvance(initial,1440);
 let state=initial;
 const ledgers=Object.fromEntries(activePopulationIds(initial.population).map(id=>[id,[]]));
 for(let i=0;i<24;i++){
  const r=benchmarkAdvance(state,60);
  for(const id of Object.keys(ledgers))ledgers[id].push(...r.npcReports[id].receipts);
  detached(state.population.actors,r.state.population.actors);
  state=reload(r.state);
 }
 assert.deepEqual(state,full.state);
 assert(full.npcEncountersCompleted.length>0);
 for(const [id,entries] of Object.entries(ledgers))assert.deepEqual(entries,full.npcReports[id].receipts);
});
test('late NPC monetary overflow after a successful social slice rolls back the entire public command',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,minute:600,place:'work',week:weekOf('rest')});
 const m=s.population.actors.m;m.week=weekOf('work');m.place='work';m.mobility.position={node:'work'};
 m.moneyCents=(BigInt(maxMoneyCents)-300n).toString();
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const snapshot=structuredClone(s),first=run(s,advance);
 assert.equal(first.elapsed,15);assert.equal(first.npcReports.m.paid,15);
 assert.equal(first.state.population.actors.m.moneyCents,(BigInt(maxMoneyCents)-75n).toString());
 const second=executeMinuteCommand(first.state,advance);
 assert.equal(second.ok,false);assert.match(second.code,/NPC_ADVANCE_FAILED:m:MONEY_OVERFLOW/);
 const whole=executeMinuteCommand(s,{type:'routine.advance',minutes:30});
 assert.equal(whole.ok,false);assert.match(whole.code,/NPC_ADVANCE_FAILED:m:MONEY_OVERFLOW/);
 assert.equal(whole.state,s);assert.equal(whole.elapsed,0);assert.deepEqual(whole.receipts,[]);
 assert.deepEqual(s,snapshot);assert(validateMinuteGame(s));
});
test('validated noncanonical actor metadata referring to a week remains detached and aliased after real internal slices',()=>{
 const input=benchmarkWorld({npcs:25,studentJobs:true,social:true}),id='g2-7',a=input.population.actors[id];
 a.extra={week:a.week,day:a.week[1]};
 assert(validateMinuteGame(input));
 const r=benchmarkAdvance(input,120),b=r.state.population.actors[id];
 assert.equal(b.extra.week,b.week);assert.equal(b.extra.day,b.week[1]);
 assert.notEqual(a.week,b.week);assert.notEqual(a.extra,b.extra);
 b.week[0][0]='rest';assert.equal(b.extra.week[0][0],'rest');assert.equal(a.week[0][0],'sleep');
 assert.equal(a.extra.week,a.week);assert.equal(a.extra.day,a.week[1]);
});

test('guarded private copy preserves ordinary graph shape and leaves only the detached agenda shared',()=>{
 const scope=createNpcDraftScope(),a=scope(fixture(),advance);
 a.extra={undefinedValue:undefined,negativeZero:-0,large:19n,nan:NaN,sparse:[{n:2},,null]};
 const metrics={npcDetachedWeekDraftClones:0,npcFullDraftClones:0,npcGuardedDraftClones:0,npcGuardedDraftFallbacks:0};
 const b=scope(a,advance,metrics);
 assert.deepEqual(b,structuredClone(a));
 assert.deepEqual(Object.keys(b),Object.keys(a));
 assert.deepEqual(Object.keys(b.extra),Object.keys(a.extra));
 assert.equal(b.week,a.week);assert(Object.is(b.extra.negativeZero,-0));assert.equal(1 in b.extra.sparse,false);
 const {week:aw,...restA}=a,{week:bw,...restB}=b;detached(restA,restB);
 b.extra.sparse[0].n=7;assert.equal(a.extra.sparse[0].n,2);
 assert.deepEqual(metrics,{npcDetachedWeekDraftClones:1,npcFullDraftClones:0,npcGuardedDraftClones:1,npcGuardedDraftFallbacks:0});
});
test('guarded private copy falls back to the complete native actor if later data introduces aliases or exotic objects',()=>{
 for(const edit of [
  a=>{a.extra={week:a.week,day:a.week[2]};},
  a=>{a.extra={a:{}};a.extra.b=a.extra.a;},
  a=>{a.extra=a;},
  a=>{a.extra=new Map([['week',a.week]]);},
  a=>{a.extra=new Date('2030-01-01');},
  a=>{a.extra=JSON.parse('{"__proto__":{"n":1}}');},
  a=>{a.extra={};Object.defineProperty(a.extra,'n',{value:1,enumerable:false});}
 ]){
  const scope=createNpcDraftScope(),a=scope(fixture(),advance);edit(a);
  const metrics={npcDetachedWeekDraftClones:0,npcFullDraftClones:0,npcGuardedDraftClones:0,npcGuardedDraftFallbacks:0};
  const b=scope(a,advance,metrics);
  assert.deepEqual(b,structuredClone(a));assert.notEqual(b.week,a.week);
  if(a.extra?.week===a.week)assert.equal(b.extra.week,b.week);
  if(a.extra?.day===a.week[2])assert.equal(b.extra.day,b.week[2]);
  if(a.extra===a)assert.equal(b.extra,b);
  if(a.extra instanceof Map)assert.equal(b.extra.get('week'),b.week);
  assert.deepEqual(metrics,{npcDetachedWeekDraftClones:0,npcFullDraftClones:1,npcGuardedDraftClones:0,npcGuardedDraftFallbacks:1});
 }
});
test('guarded draft fallback evaluates a later nested accessor only through the native clone',()=>{
 const scope=createNpcDraftScope(),a=scope(fixture(),advance);
 let reads=0;a.extra={get n(){reads++;return 1;}};
 const metrics={npcDetachedWeekDraftClones:0,npcFullDraftClones:0,npcGuardedDraftClones:0,npcGuardedDraftFallbacks:0};
 const b=scope(a,advance,metrics);
 assert.equal(reads,1);assert.deepEqual(b.extra,{n:1});assert.notEqual(b.week,a.week);
 assert.equal(metrics.npcGuardedDraftFallbacks,1);
});

test('sleep lease eligibility reuses only owned validated agendas and rejects newly introduced nonordinary or aliased graphs',()=>{
 const original=fixture(),scope=createNpcDraftScope(),a=scope(original,advance);
 assert.equal(scope.canDeferSleep(original),false);
 assert.equal(scope.canDeferSleep(a),false);
 scope.validateWeek(a.week,()=>true);
 assert.equal(scope.canDeferSleep(a),true);
 assert.equal(createNpcDraftScope().canDeferSleep(a),false);
 for(const extra of [{day:a.week[2]},a.week,new Map(),new Date(),{root:a}]){
  a.extra=extra;assert.equal(scope.canDeferSleep(a),false);
 }
 const shared={n:1};a.extra={left:shared,right:shared};
 assert.equal(scope.canDeferSleep(a),false);
 a.extra={left:{n:1},right:{n:1}};
 assert.equal(scope.canDeferSleep(a),true);
 delete a.extra;
 assert.deepEqual(original,fixture());
});

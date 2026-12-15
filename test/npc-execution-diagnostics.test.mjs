import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,measureNpcExecution,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {npcActor,replaceNpcActor} from '../web/application/minute-population.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {validateDistrictRoster} from '../web/domain/district.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
import {createNpcDraftScope} from '../web/application/npc-draft-scope.mjs';
import {sameWeek,validateScheduledWorkCapacity} from '../web/domain/student-employment.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const command=minutes=>({type:'routine.advance',minutes});
function conserved(m,result){
 const minutes=Object.values(result.npcReports??{}).reduce((n,r)=>n+r.elapsed,0);
 assert.equal(m.npcExactMinutes+m.npcMinuteSteps,minutes);
 assert.equal(m.npcHorizonQueries,m.npcExactSpans+m.npcMinuteAttempts);
 assert.equal(m.npcExactSpans,Object.values(m.exactSpansByKind).reduce((a,b)=>a+b,0));
 assert.equal(m.npcDispatches,m.npcFullDraftClones+m.npcDetachedWeekDraftClones);
 assert.equal(m.npcGuardedDraftClones,m.npcDetachedWeekDraftClones);
 assert.ok(m.npcGuardedDraftFallbacks<=m.npcFullDraftClones);
 assert.equal(m.npcOutputValidations,m.npcDispatches);
 assert.equal(m.npcDenseWeekChecks+m.npcDenseWeekCacheHits,m.npcOutputValidations+m.npcWorldSliceValidations);
 assert.ok(m.npcMinuteAttempts>=m.npcMinuteSteps);
}
for(const social of [false,true])test('100 NPC actual execution counters preserve the complete day result; social='+social,()=>{
 const initial=benchmarkWorld({npcs:100,social,studentJobs:true}),before=structuredClone(initial);
 const expected=benchmarkAdvance(initial,1440);
 const {result,metrics:m}=measureNpcExecution(initial,command(1440));
 assert.deepEqual(result,expected);
 assert.deepEqual(initial,before);
 conserved(m,result);
 assert.equal(m.worldSlices,social?96:1);
 assert.equal(m.detailPlans,m.worldSlices);
 assert.equal(m.npcRosterChecks,1);
 assert.equal(m.npcRosterCacheHits,social?95:0);
 assert.equal(m.npcRosterChecks+m.npcRosterCacheHits,m.worldSlices);
 assert.equal(m.npcWorldSliceValidations,m.worldSlices*100);
 assert.ok(m.npcDispatches>=m.worldSlices*100);
 assert.ok(m.npcExactMinutes>0&&m.npcMinuteSteps>0&&m.npcAgendaPlans>0);
 assert.ok(m.npcFullDraftClones>=100);
 if(social){
  assert.equal(m.npcDetachedWeekDraftClones,9500);
  assert.equal(m.npcGuardedDraftClones,9500);
  assert.equal(m.npcGuardedDraftFallbacks,0);
  assert.equal(m.npcDenseWeekChecks,100);
  assert.equal(m.npcDenseWeekCacheHits,19100);
  assert.equal(m.npcStudentWeekChecks,144);
  assert.equal(m.npcStudentWeekCacheHits,4560);
  assert.equal(m.npcWorkCapacityChecks,1);
  assert.equal(m.npcWorkCapacityCacheHits,95);
 }else{
  assert.equal(m.npcDetachedWeekDraftClones,0);
  assert.equal(m.npcGuardedDraftClones,0);
  assert.equal(m.npcGuardedDraftFallbacks,0);
  assert.equal(m.npcDenseWeekChecks,200);
  assert.equal(m.npcDenseWeekCacheHits,0);
  assert.equal(m.npcStudentWeekChecks,49);
  assert.equal(m.npcStudentWeekCacheHits,0);
  assert.equal(m.npcWorkCapacityChecks,1);
  assert.equal(m.npcWorkCapacityCacheHits,0);
 }
 assert.deepEqual(measureNpcExecution(initial,command(1440)),{result,metrics:m});
 console.log('NPC_EXECUTION '+JSON.stringify({npcs:100,social,minutes:1440,...m}));
});
test('single minute and fresh scope after save/load retain exact counters without cross-call state',()=>{
 const initial=benchmarkWorld({npcs:2,social:true});
 const first=measureNpcExecution(initial,command(1));
 assert.equal(first.metrics.worldSlices,1);
 assert.equal(first.metrics.npcDispatches,2);
 assert.equal(first.metrics.npcMinuteSteps,2);
 assert.equal(first.metrics.npcExactMinutes,0);
 assert.equal(first.metrics.npcFullDraftClones,2);
 conserved(first.metrics,first.result);
 const second=measureNpcExecution(loadMinuteGame(JSON.stringify(first.result.state)),command(1));
 assert.equal(second.metrics.npcDispatches,2);
 assert.equal(second.metrics.npcFullDraftClones,2);
 conserved(second.metrics,second.result);
 assert.equal(first.metrics.npcDispatches,2);
});
test('non-population and invalid advances cannot fabricate NPC work',()=>{
 const initial=createMinuteGame({profile:'basic'});
 const expected=executeMinuteCommand(initial,command(10)),measured=measureNpcExecution(initial,command(10));
 assert.deepEqual(measured.result,expected);
 assert.equal(measured.metrics.npcDispatches,0);
 const invalid=measureNpcExecution(benchmarkWorld({npcs:2}),command(0));
 assert.equal(invalid.result.ok,false);
 assert.equal(invalid.metrics.npcDispatches,0);
 assert.equal(invalid.metrics.npcMinuteSteps,0);
});
test('failed remote payroll reports attempted work but never commits or mutates input',()=>{
 let state=createMinuteGame({profile:'basic',walking:true,population:true,minute:1430,place:'park'});
 let actor=npcActor(state,'m');
 actor.place='work';actor.mobility.position={node:'work'};
 actor.moneyCents=(BigInt(maxMoneyCents)-15n).toString();
 actor=run(actor,{type:'activity.start',id:'work',duration:20}).state;
 state={...state,population:replaceNpcActor(state.population,'m',actor)};
 const original=structuredClone(state),expected=executeMinuteCommand(state,command(20));
 const measured=measureNpcExecution(state,command(20));
 assert.deepEqual(measured.result,expected);
 assert.equal(measured.result.ok,false);
 assert.equal(measured.result.code,'NPC_ADVANCE_FAILED:m:MONEY_OVERFLOW');
 assert.equal(measured.result.state,state);
 assert.deepEqual(state,original);
 assert.ok(measured.metrics.npcDispatches>0&&measured.metrics.npcHorizonQueries>0);
 assert.equal(measureNpcExecution(createMinuteGame({profile:'basic'}),command(1)).metrics.npcDispatches,0);
});

test('noncanonical aliased agenda is not cached during multi-slice execution',()=>{
 const initial=benchmarkWorld({npcs:2,social:true});
 const actor=initial.population.actors.m;
 actor.extra={week:actor.week};
 const {result,metrics:m}=measureNpcExecution(initial,command(30));
 assert.ok(result.ok,result.code);
 assert.equal(m.npcDenseWeekChecks,5);
 assert.equal(m.npcDenseWeekCacheHits,3);
 assert.equal(result.state.population.actors.m.extra.week,result.state.population.actors.m.week);
 assert.notEqual(result.state.population.actors.m.week,actor.week);
 conserved(m,result);
});
test('public commands and loads reject mutated agendas after cached internal validation',()=>{
 const initial=benchmarkWorld({npcs:2,social:true});
 const {result,metrics}=measureNpcExecution(initial,command(30));
 assert.ok(result.ok,result.code);assert.ok(metrics.npcDenseWeekCacheHits>0);
 const state=result.state;
 state.population.actors.m.week[0][0]='invalid';
 const next=measureNpcExecution(state,command(30));
 assert.equal(next.result.ok,false);assert.equal(next.result.code,'MINUTE_ROUTINE');
 assert.equal(next.result.state,state);assert.equal(next.metrics.npcDenseWeekCacheHits,0);
 assert.throws(()=>loadMinuteGame(JSON.stringify(state)),{code:'MINUTE_ROUTINE'});
});

test('employment cache keys include canonical reference and reject mutable or unowned templates',()=>{
 const scope=createNpcDraftScope(),initial=benchmarkWorld({npcs:2}),actor=npcActor(initial,'m');
 const draft=scope(actor,command(15)),week=draft.week;
 const frozen=Object.freeze(week.map(day=>Object.freeze([...day])));
 const other=Object.freeze(frozen.map((day,d)=>d===0?Object.freeze(day.map((id,h)=>h===0?'rest':id)):day));
 const metrics={npcStudentWeekChecks:0,npcStudentWeekCacheHits:0};
 assert(scope.validateStudentWeek(week,frozen,sameWeek,metrics));
 assert(scope.validateStudentWeek(week,frozen,sameWeek,metrics));
 assert(!scope.validateStudentWeek(week,other,sameWeek,metrics));
 const mutable=structuredClone(frozen);
 assert(scope.validateStudentWeek(week,mutable,sameWeek,metrics));
 mutable[0][0]='rest';assert(!scope.validateStudentWeek(week,mutable,sameWeek,metrics));
 assert(scope.validateStudentWeek(actor.week,frozen,sameWeek,metrics));
 assert(scope.validateStudentWeek(actor.week,frozen,sameWeek,metrics));
 assert.deepEqual(metrics,{npcStudentWeekChecks:6,npcStudentWeekCacheHits:1});
});
test('capacity cache invalidates for workplace, membership, agenda and unowned references',()=>{
 const scope=createNpcDraftScope(),initial=benchmarkWorld({npcs:2});
 const a=scope(npcActor(initial,'m'),command(15)),b=scope(npcActor(initial,'f'),command(15));
 const actors={m:a,f:b},metrics={npcWorkCapacityChecks:0,npcWorkCapacityCacheHits:0};
 const check=records=>scope.validateWorkCapacity(records,validateScheduledWorkCapacity,metrics);
 check(actors);check({...actors});
 check({m:{...a,workplace:'work2'},f:b});
 check(actors);check({m:a});check(actors);
 check({m:{...a,week:structuredClone(a.week)},f:b});check(actors);check(actors);
 assert.deepEqual(metrics,{npcWorkCapacityChecks:7,npcWorkCapacityCacheHits:2});
 assert.throws(()=>check({m:{...a,workplace:'bad'},f:b}),{code:'UNKNOWN_DISTRICT_WORKPLACE'});
});
test('unowned employed agenda forces full capacity validation at every measured slice',()=>{
 const initial=benchmarkWorld({npcs:25,social:true,studentJobs:true});
 const actor=initial.population.actors.m;actor.extra={week:actor.week};
 const {result,metrics:m}=measureNpcExecution(initial,command(30));
 assert.ok(result.ok,result.code);
 assert.equal(m.npcWorkCapacityChecks,2);
 assert.equal(m.npcWorkCapacityCacheHits,0);
 assert.equal(result.state.population.actors.m.extra.week,result.state.population.actors.m.week);
 const output=result.state;
 output.population.actors.f.week[0][18]='rest';
 const invalid=measureNpcExecution(output,command(30));
 assert.equal(invalid.result.ok,false);assert.equal(invalid.result.code,'INVALID_STUDENT_SHIFT');
 assert.equal(invalid.result.state,output);
 assert.throws(()=>loadMinuteGame(JSON.stringify(output)),{code:'INVALID_STUDENT_SHIFT'});
});

test('static roster reuse requires exact ordered identities and mutable legacy values',()=>{
 const scope=createNpcDraftScope(),p={...npcIdentity('p')},m={...npcIdentity('m')},f={...npcIdentity('f')};
 const roster=[p,m,f,npcIdentity('n1')],metrics={npcRosterChecks:0,npcRosterCacheHits:0};
 assert.doesNotThrow(()=>validateDistrictRoster(roster));
 scope.validateRoster(roster,metrics);scope.validateRoster([...roster],metrics);
 assert.deepEqual(metrics,{npcRosterChecks:1,npcRosterCacheHits:1});
 // A fresh object or changed order cannot hit even when valid.
 scope.validateRoster([p,f,m,roster[3]],metrics);
 scope.validateRoster(roster,metrics);
 assert.equal(metrics.npcRosterChecks,3);
 m.home='unknown';
 assert.throws(()=>scope.validateRoster(roster,metrics),{code:'UNKNOWN_DISTRICT_RESIDENCE'});
 m.home=npcIdentity('m').home;
 scope.validateRoster(roster,metrics);
 // Missing and explicitly present undefined are different for hasOwn.
 m.socialPlace=undefined;
 assert.throws(()=>scope.validateRoster(roster,metrics),{code:'UNKNOWN_DISTRICT_SOCIAL_PLACE'});
 delete m.socialPlace;
 scope.validateRoster(roster,metrics);
 m.id=p.id;
 assert.throws(()=>scope.validateRoster(roster,metrics),{code:'DUPLICATE_DISTRICT_IDENTITY'});
 m.id='m';scope.validateRoster(roster,metrics);
 assert.deepEqual(metrics,{npcRosterChecks:9,npcRosterCacheHits:1});
 const fresh=createNpcDraftScope();
 fresh.validateRoster(roster,metrics);
 assert.equal(metrics.npcRosterChecks,10);
});
test('inherited or accessor roster fields always take the original validation path',()=>{
 const scope=createNpcDraftScope(),p=npcIdentity('p'),f=npcIdentity('f');
 let home='b01-1';
 const m=Object.freeze({...npcIdentity('m'),get home(){return home;}});
 const metrics={npcRosterChecks:0,npcRosterCacheHits:0};
 scope.validateRoster([p,m,f],metrics);scope.validateRoster([p,m,f],metrics);
 home='unknown';
 assert.throws(()=>scope.validateRoster([p,m,f],metrics),{code:'UNKNOWN_DISTRICT_RESIDENCE'});
 const inherited=Object.create({home:'b01-1'});
 Object.assign(inherited,{id:'m',job:'Electricista'});
 scope.validateRoster([p,inherited,f],metrics);scope.validateRoster([p,inherited,f],metrics);
 assert.deepEqual(metrics,{npcRosterChecks:5,npcRosterCacheHits:0});
});
test('public commands and loading still validate legacy identities and saved site assignments',()=>{
 const initial=benchmarkWorld({npcs:10,social:true});
 const measured=measureNpcExecution(initial,command(30));
 assert.ok(measured.result.ok,measured.result.code);
 assert.ok(measured.metrics.npcRosterCacheHits>0);
 const current=measured.result.state,legacy=npcIdentity('m'),home=legacy.home;
 try{
  legacy.home='unknown';
  const rejected=measureNpcExecution(current,command(30));
  assert.equal(rejected.result.ok,false);
  assert.equal(rejected.result.code,'UNKNOWN_DISTRICT_RESIDENCE');
  assert.equal(rejected.result.state,current);
  assert.equal(rejected.metrics.npcRosterCacheHits,0);
  assert.throws(()=>loadMinuteGame(JSON.stringify(current)),{code:'UNKNOWN_DISTRICT_RESIDENCE'});
 }finally{legacy.home=home;}
 const invalid=structuredClone(current);
 invalid.population.actors.m.workplace='work2';
 const rejected=measureNpcExecution(invalid,command(30));
 assert.equal(rejected.result.ok,false);assert.equal(rejected.result.code,'INVALID_NPC_SITES');
 assert.equal(rejected.result.state,invalid);assert.equal(rejected.metrics.npcRosterCacheHits,0);
 assert.deepEqual(loadMinuteGame(JSON.stringify(current)),current);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createNpcDraftScope} from '../web/application/npc-draft-scope.mjs';
import {createHybridWorldValidator,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {validDenseWeek} from '../web/domain/routines.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {measureOwnedObservationCase} from '../scripts/audit-owned-observation.mjs';

const dense=()=>Array.from({length:7},()=>Array(24).fill('rest'));
const freeze=w=>Object.freeze(w.map(day=>Object.freeze(day)));
const catalogue=Object.freeze({rest:60});
test('only immutable own data agendas may reuse successful dense checks',()=>{
 const scope=createNpcDraftScope({reuseFrozenValidationWeeks:true});
 let calls=0;const validate=w=>{calls++;return validDenseWeek(w,catalogue);};
 const w=freeze(dense());
 assert(scope.validateWeek(w,validate));assert(scope.validateWeek(w,validate));assert.equal(calls,1);
 const mutable=Object.freeze(dense());
 assert(scope.validateWeek(mutable,validate));mutable[0][0]='bad';assert(!scope.validateWeek(mutable,validate));
 let cell='rest';const accessor=dense();
 Object.defineProperty(accessor[0],'0',{enumerable:true,configurable:true,get:()=>cell});
 const frozen=freeze(accessor);
 assert(scope.validateWeek(frozen,validate));cell='bad';assert(!scope.validateWeek(frozen,validate));
 assert.equal(calls,5);
 const ordinary=createNpcDraftScope();
 ordinary.validateWeek(w,validate);ordinary.validateWeek(w,validate);assert.equal(calls,7);
});
test('static scope preserves every dynamic, roster, site and mutable agenda validation',()=>{
 const s=benchmarkWorld({npcs:100,social:true,studentJobs:true}),validate=createHybridWorldValidator();
 for(const actor of Object.values(s.population.actors))actor.week=freeze(actor.week);
 assert(validate(s));assert(validate(s));assert(validateMinuteGame(s));
 for(const mutate of [
  w=>{w.population.actors.m.moneyCents='invalid';},
  w=>{w.population.actors.m.mobility.position={node:'park'};},
  w=>{w.population.actors.m.needs.health=-1;},
  w=>{w.population.actors.m.week[0][0]='invalid';},
  w=>{delete w.population.actors.m;}
 ]){
  const bad=structuredClone(s);mutate(bad);
  let error;try{validateMinuteGame(bad);}catch(e){error=e;}
  assert(error,'fixture corruption must be rejected by canonical validator');
  assert.throws(()=>validate(bad),{code:error.code});
 }
 assert(validate(s));
});
const options={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true};
function owner(s,cache){
 const lab=createHybridPlayerTransactionLab(s,{...options,cacheOwnedValidation:cache});
 const ids=activePopulationIds(s.population);
 lab.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:ids.slice(0,1),lod2:[],lod3:ids.slice(1),lod4:[]});
 return lab;
}
const checkpoint=l=>({raw:l.saveCanonical(),registry:l.inspectRepresentations(),social:l.socialView(),observation:l.observe()});
test('cached observed world retains exact facts, private rollback, lease materialization and reload',()=>{
 const s=benchmarkWorld({npcs:100,social:true,studentJobs:true}),a=owner(s,false),b=owner(s,true);
 for(const command of [{type:'initiative.configure',enabled:true},{type:'routine.advance',minutes:30},{type:'routine.advance',minutes:5},{type:'routine.advance',minutes:40}]){
  const before=checkpoint(b);
  assert.throws(()=>b.executeObserved(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
  assert.deepEqual(checkpoint(b),before);
  const x=a.executeObserved(command),y=b.executeObserved(command);
  assert(x.ok,x.code);assert.deepEqual(y,x);assert.deepEqual(checkpoint(b),checkpoint(a));
 }
 const raw=b.saveCanonical(),loaded=loadHybridPlayerTransactionLab(raw,{...options,cacheOwnedValidation:true});
 assert.equal(loaded.saveCanonical(),raw);assert.deepEqual(loaded.observe(),b.observe());
});
test('paired validation audit retains full independent checkpoint and observation fingerprints',()=>{
 const control=measureOwnedObservationCase({npcs:4,minutes:60,observed:true});
 const candidate=measureOwnedObservationCase({npcs:4,minutes:60,observed:true,cacheOwnedValidation:true});
 for(const k of ['fingerprint','finalFingerprint','actorMinutes','saveBytes','offers','completed','commands'])assert.equal(candidate[k],control[k]);
 assert.equal(candidate.cacheOwnedValidation,true);assert(candidate.phaseMs.worldValidation>0);
});

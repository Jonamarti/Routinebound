import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const actor=options=>({...createMinuteGame({profile:'learning',walking:true,...options}),automaticHydration:true});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const routine=(s,minutes)=>run(s,{type:'routine.advance',minutes}).state;
function skilled(s){
 s.skills.coding=52;s.memory.coding=74;s.idle.coding=4319;
 s.skills.judo=12;s.memory.judo=30;s.idle.judo=90;
 s.log=['Existing personal history'];return s;
}
test('hybrid transition roundtrip preserves identity and exact detailed fields, with exclusive ownership and causal pins',()=>{
 const lab=createHybridTransitionLab(),a=skilled(actor()),before=structuredClone(a);
 lab.register('resident',a);assert.equal(lab.size,1);
 assert.throws(()=>lab.register('resident',a),/INVALID_HYBRID_RESIDENT/);
 assert.throws(()=>lab.register('p',a),/INVALID_HYBRID_RESIDENT/);
 const first=lab.demote('resident',2);assert.equal(first.lod,2);assert(!Object.hasOwn(first,'actor'));
 first.record.needs.health=0;
 assert.deepEqual(lab.promote('resident'),before);
 const pinned=lab.pin('resident');pinned.log.push('not authoritative');
 assert.throws(()=>lab.demote('resident'),/HYBRID_DEMOTION_BLOCKED/);
 assert.equal(lab.unpin('resident'),true);lab.demote('resident',3);
 assert.deepEqual(lab.promote('resident'),before);
 assert.deepEqual(a,before);assert.equal(lab.size,1);assert.equal(lab.templateCount,1);
});
test('promoting an interrupted sleeper reconciles all exact needs, money and idle learning after split compact spans',()=>{
 const lab=createHybridTransitionLab(),s=skilled(start(actor(),'sleep',{duration:360})),before=structuredClone(s);
 lab.register('sleeper',s);lab.demote('sleeper');
 lab.advanceCompact(100);lab.advanceCompact(157);
 assert.equal(lab.view('sleeper').idleElapsed,157);
 const detailed=lab.pin('sleeper'),expected=routine(s,157);
 assert.deepEqual(detailed,expected);assert(validateMinuteGame(detailed));
 assert.equal(detailed.timeline.activity.end,360);
 assert.equal(lab.view('sleeper').pinned,true);assert.deepEqual(s,before);
 const cancel=run(detailed,{type:'activity.cancel'}).state;
 assert.equal(cancel.timeline.activity,null);assert.equal(cancel.timeline.minute,157);
});
test('promotion during a physical route retains the same current position, destination and valid continuation',()=>{
 const lab=createHybridTransitionLab(),s=skilled(start(actor({minute:480}),'travel',{destination:'work'}));
 assert(s.timeline.activity.end>481);lab.register('walker',s);lab.demote('walker');
 lab.advanceCompact(481);
 const p=lab.promote('walker'),expected=routine(s,1);
 assert.deepEqual(p,expected);assert.equal(p.place,null);
 assert.deepEqual(currentWalkingPosition(p),currentWalkingPosition(expected));
 const left=s.timeline.activity.end-481;
 assert.deepEqual(routine(p,left),routine(expected,left));assert.equal(routine(p,left).place,'work');
});
test('basic-profile residents can cross skill activities without changing frozen learning; policies remain distinct',()=>{
 const lab=createHybridTransitionLab(),week=Array.from({length:7},()=>Array(24).fill('study'));
 const a=skilled(actor({profile:'basic',place:'school',minute:540,week}));
 const b={...structuredClone(a),automaticHydration:false};
 lab.register('hydrated',a);lab.register('manual',b);lab.demote('hydrated');lab.demote('manual');
 const out=lab.advanceCompact(600);assert.equal(out.metrics.residentCount,2);
 assert.deepEqual(lab.promote('hydrated'),routine(a,60));assert.deepEqual(lab.promote('manual'),routine(b,60));
});
test('skill exposure or a pinned/unsupported resident cannot silently lose learning or publish a partial batch',()=>{
 const lab=createHybridTransitionLab(),sleep=start(actor({minute:540}),'sleep',{duration:60});
 const study=start(actor({minute:540,place:'school'}),'study',{duration:60});
 lab.register('sleep',sleep);lab.register('study',study);lab.demote('sleep');lab.demote('study');
 const before=[lab.view('sleep'),lab.view('study')];
 assert.throws(()=>lab.advanceCompact(555),{code:'HYBRID_LEARNING_DETAIL_REQUIRED'});
 assert.deepEqual([lab.view('sleep'),lab.view('study')],before);
 assert.deepEqual(lab.pin('study'),study);
 lab.advanceCompact(555);assert.deepEqual(lab.promote('sleep'),routine(sleep,15));
 const secondary=run(start(actor({place:'work'}),'work',{duration:60}),{type:'secondary.start',id:'water'}).state;
 lab.register('secondary',secondary);
 assert.throws(()=>lab.demote('secondary'),/HYBRID_DETAILED_REQUIRED/);
 assert.deepEqual(lab.view('secondary').actor,secondary);
 const extra={...actor(),extra:{unmodeled:'keep'}};
 assert.throws(()=>lab.register('unmodeled',extra),/HYBRID_UNSUPPORTED_DETAIL/);
 assert.equal(lab.size,3);
});

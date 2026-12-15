import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {compareHybridCohort,verifyHybridCohortReplay} from '../scripts/compare-hybrid-cohort.mjs';

test('compact stage publishes evolved continuity in mixed and compact advances and diagnostic reads never promote or mutate',()=>{
 const lab=createHybridTransitionLab({learningMode:'reduced'}),week=Array.from({length:7},()=>Array(24).fill('study'));
 const source={...createMinuteGame({profile:'learning',walking:true,place:'school',minute:540,week}),automaticHydration:true};
 lab.register('learner',source);lab.demote('learner');
 lab.advanceCompact(555);const first=lab.readActor('learner'),before=lab.inspectRepresentations();
 assert(first.skills.coding>0);assert.equal(first.idle.judo,15);assert.equal(lab.view('learner').lod,3);
 first.skills.coding=0;before.residents[0].continuity.skills.coding=0;
 assert(lab.readActor('learner').skills.coding>0);
 lab.advanceHybrid(600);const after=lab.readActor('learner');
 const expected=executeMinuteCommand(source,{type:'routine.advance',minutes:60});
 assert(expected.ok,expected.code);
 assert.deepEqual(after.idle,expected.state.idle);
 assert(Math.abs(after.skills.coding-expected.state.skills.coding)<.08);
 assert(after.skills.coding>after.skills.judo);
 assert.equal(lab.inspectRepresentations().residents[0].continuity.idle.judo,60);
 assert.deepEqual(lab.promote('learner'),after);
});
test('paired mixed cohort comparator includes real learning and both transitions without treating projected bytes as saves',()=>{
 const r=compareHybridCohort({npcs:10,pairs:1,repeats:1});
 assert.equal(r.pairs,1);assert.equal(r.actors,10);assert.equal(r.minutes,1440);
 assert.match(r.fingerprint,/^[a-f0-9]{64}$/);assert(r.advanceRatioMedian>0);
 assert(r.mixedMetrics.promotions>0&&r.mixedMetrics.demotions>0&&r.mixedMetrics.practiceBlocks>0);
 assert.equal(r.mixedMetrics.actorMinutes,14400);assert.equal(r.detailedMetrics.compactActorMinutes,0);
 assert(r.representationBytes.mixedMedian>0&&r.postGcHeapUsedBytes.ratioMedian>0);
 assert(r.learningErrors.maxSkillError<=.5&&r.learningErrors.maxMemoryError<=.5);
 assert.throws(()=>compareHybridCohort({npcs:101}));
});
test('mixed replay observes exact nonlearning state and resources through repeated promotions and demotions',()=>{
 const r=verifyHybridCohortReplay({npcs:10,days:2});
 assert.equal(r.checkpoints.length,8);assert.equal(r.checkpoints.at(-1).minute,2880);
 assert.equal(r.samples,240);assert.equal(r.actorMinutes,28800);
 assert(r.promotions>0&&r.demotions>0&&r.compactActorMinutes>0&&r.detailedActorMinutes>0);
 assert(r.maxSkillError<=.5&&r.maxMemoryError<=.5);
 assert.match(r.traceFingerprint,/^[a-f0-9]{64}$/);assert.throws(()=>verifyHybridCohortReplay({days:29}));
});

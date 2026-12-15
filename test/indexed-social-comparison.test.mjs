import test from 'node:test';
import assert from 'node:assert/strict';
import {compareIndexedSocial,verifyIndexedSocialReplay} from '../scripts/compare-indexed-social.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {createWorldSpatialIndex,indexedLocalNpcContacts} from '../web/application/npc-spatial-index.mjs';
import {hybridDetailPlan} from '../web/application/hybrid-detail-policy.mjs';
import {createDynamicHybridDetailPolicy} from '../web/application/hybrid-dynamic-detail.mjs';

test('indexed contact observations drive the same detail plan without granting knowledge or accepting unknown and duplicate ids',()=>{
 const world=benchmarkWorld({npcs:10,social:true}),idx=createWorldSpatialIndex(world);
 const contacts=indexedLocalNpcContacts(world,idx),before=structuredClone(world);
 assert.deepEqual(hybridDetailPlan(world,{localContacts:contacts}),hybridDetailPlan(world));
 const indexed=createDynamicHybridDetailPolicy(),ordinary=createDynamicHybridDetailPolicy();
 assert.deepEqual(indexed.reconcile(world,{localContacts:contacts}),ordinary.reconcile(world));
 const last=indexed.current();
 assert.throws(()=>indexed.reconcile(world,{localContacts:[{id:'missing'}]}),/INVALID_INDEXED_DETAIL_CONTACTS/);
 assert.throws(()=>hybridDetailPlan(world,{localContacts:[{id:'m'},{id:'m'}]}),/INVALID_INDEXED_DETAIL_CONTACTS/);
 assert.deepEqual(indexed.current(),last);assert.deepEqual(world,before);
});
test('indexed shared-social paired comparator compares the same work with actual policy and real observations',()=>{
 const r=compareIndexedSocial({npcs:10,pairs:1,repeats:1});
 assert.equal(r.actors,10);assert.equal(r.pairs,1);assert.equal(r.minutes,1440);
 assert.match(r.fingerprint,/^[a-f0-9]{64}$/);assert(r.advanceRatioMedian>0);
 assert.equal(r.mixedMetrics.boundaries,96);assert.equal(r.mixedMetrics.actorMinutes,14400);
 assert.equal(r.detailedMetrics.compactActorMinutes,0);assert(r.mixedMetrics.compactActorMinutes>0);
 assert.equal(r.spatial.queries,97);
 assert(r.mixedMetrics.demotions>0&&r.mixedMetrics.observedContacts>0);
 assert(r.learningErrors.maxSkillError<=.5&&r.learningErrors.maxMemoryError<=.5);
 assert(r.representationBytes.mixedMedian>0&&r.postGcHeapUsedBytes.ratioMedian>0);
 assert.throws(()=>compareIndexedSocial({npcs:101}));
});
test('indexed dynamic mixed replay agrees with canonical social and perception at every real boundary',()=>{
 const r=verifyIndexedSocialReplay({npcs:10,days:2});
 assert.equal(r.boundaries,192);assert.equal(r.actorMinutes,28800);assert.equal(r.samples,5760);
 assert.equal(r.checkpoints.length,2);assert.equal(r.checkpoints.at(-1).minute,2880);
 assert.equal(r.spatial.queries,193);assert(r.mixedMetrics===undefined);
 assert(r.compactActorMinutes>0&&r.detailedActorMinutes>0);
 assert(r.maxSkillError<=.5&&r.maxMemoryError<=.5);
 assert.match(r.traceFingerprint,/^[a-f0-9]{64}$/);
 assert.throws(()=>verifyIndexedSocialReplay({days:8}));
});

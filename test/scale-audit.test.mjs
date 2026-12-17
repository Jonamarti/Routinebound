import test from 'node:test';
import assert from 'node:assert/strict';
import {measureIndexedScaleCase,verifyIndexedSocialReplay} from '../scripts/compare-indexed-social.mjs';
import {captureDistrictOccupancy,createOccupancyAccumulator} from '../scripts/occupancy-minute.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {districtPlaces} from '../web/domain/district.mjs';
import {createScaleDistrictPlan} from '../web/domain/scale-district-plan.mjs';

test('single scale timing sample records actual boundaries and deterministic workload',()=>{
 const r=measureIndexedScaleCase({npcs:10,days:1,mode:'detailed'});
 assert.equal(r.metrics.actorMinutes,14400);assert.equal(r.metrics.boundaries,96);
 assert.match(r.fingerprint,/^[a-f0-9]{64}$/);assert.match(r.learningFingerprint,/^[a-f0-9]{64}$/);
 assert(r.boundaryMs.max>=r.boundaryMs.p95&&r.boundaryMs.p95>=r.boundaryMs.p50);
 assert(r.coreWallMs>0&&r.peakRssKiB>0&&r.diagnosticStateBytes>0);
});
test('oracle audit measures canonical save/load and committed occupancy without changing the trace',()=>{
 const opts={npcs:10,days:1,deferQuietSleep:true,reuseDetailedDrafts:true};
 const base=verifyIndexedSocialReplay(opts),r=verifyIndexedSocialReplay({...opts,auditScale:true});
 assert.equal(r.traceFingerprint,base.traceFingerprint);assert.equal(r.maxSkillError,base.maxSkillError);
 assert.equal(r.scaleAudit.persistence.length,1);assert(r.scaleAudit.persistence[0].saveBytes>0);
 assert.equal(r.scaleAudit.occupancy.samples,96);assert.equal(r.scaleAudit.occupancy.personSamples,11*96);
});
test('expanded occupancy catalogue includes exactly the enabled sectors',()=>{
 const world=benchmarkWorld({npcs:250,social:true,studentJobs:true});
 const places=[...districtPlaces,...createScaleDistrictPlan(250).places],snapshot=captureDistrictOccupancy(world,places);
 assert.equal(snapshot.actors,251);assert(Object.hasOwn(snapshot.byPlace,'scale-v1-s03-park'));
 assert(!Object.hasOwn(snapshot.byPlace,'scale-v1-s04-park'));
 const acc=createOccupancyAccumulator(places,0);acc.observe(snapshot);
 const summary=acc.summary();assert.equal(summary.personSamples,251);assert.equal(summary.venues.length,places.length);
});

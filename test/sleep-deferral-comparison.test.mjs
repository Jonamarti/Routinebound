import test from 'node:test';
import assert from 'node:assert/strict';
import {compareSleepDeferral,verifySleepDeferralReplay} from '../scripts/compare-sleep-deferral.mjs';

test('opt-in paired comparator exercises independent workers and verifies actual command fingerprints and calls',()=>{
 const r=compareSleepDeferral({npcs:10,minutes:120,pairs:1,repeats:1});
 assert.match(r.fingerprint,/^[a-f0-9]{64}$/);assert.equal(r.pairs,1);
 assert.equal(r.samples.length,1);assert.equal(r.samples[0].order,'base-head');
 assert.equal(r.ordinaryActorCalls-r.deferredActorCalls,r.avoidedActorCalls);
 assert.equal(r.avoidedActorCalls,r.deferral.batches);
 assert.equal(r.deferral.fallbackCommands,0);
 assert(r.advanceRatioMedian>0&&r.peakRssKiB.ratioMedian>0);
 assert.throws(()=>compareSleepDeferral({npcs:101}));
});
test('opt-in replay verifies independent reloaded worlds and exact full-day reports',()=>{
 const r=verifySleepDeferralReplay({npcs:10,days:2});
 assert.equal(r.checkpoints.length,2);
 assert.equal(r.checkpoints[1].minute,2880);
 assert.equal(r.fallbackCommands,0);
 assert.equal(r.populationRequests-r.actualActorCalls,r.batches);
 assert.equal(r.starts,r.batches+r.flushes);
 assert.match(r.traceFingerprint,/^[a-f0-9]{64}$/);
 assert.throws(()=>verifySleepDeferralReplay({days:29}));
});

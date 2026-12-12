import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {summarizePairs,compareScenario,pairedScenarios} from '../scripts/compare-minute.mjs';
const result=(advanceMs,validationMs=1)=>({fingerprint:'a'.repeat(64),saveBytes:100,actors:51,minutes:1440,advanceMs,validation:{medianMs:validationMs}});
test('paired comparison uses within-pair ratios and retains the alternating sample order',()=>{
 const s=summarizePairs([{base:result(100,2),head:result(80,1),order:'base-head'},
  {base:result(200,4),head:result(180,2),order:'head-base'},
  {base:result(400,8),head:result(200,4),order:'base-head'}]);
 assert.equal(s.advanceRatioMedian,.8);assert.deepEqual(s.advanceRatioRange,[.5,.9]);
 assert.equal(s.validationRatioMedian,.5);assert.equal(s.advanceBaseMedianMs,200);
 assert.equal(s.advanceHeadMedianMs,180);assert.deepEqual(s.samples.map(x=>x.order),['base-head','head-base','base-head']);
});
test('paired comparison rejects changed full result fingerprints or save sizes, including baseline drift',()=>{
 const a=result(100),b=result(90);
 const pair=(base,head)=>({base,head,order:'base-head'});
 assert.throws(()=>summarizePairs([pair(a,{...b,fingerprint:'b'.repeat(64)})]),/fingerprint differs/);
 assert.throws(()=>summarizePairs([pair(a,{...b,saveBytes:99})]),/Save size differs/);
 const c={...a,fingerprint:'c'.repeat(64)};
 assert.throws(()=>summarizePairs([pair(a,b),pair(c,c)]),/Baseline changed/);
});
test('real same-checkout paired run returns stable exact results from fresh workers',()=>{
 const base=fileURLToPath(new URL('../',import.meta.url));
 const s=compareScenario({base,scenario:'solo',pairs:2,minutes:60});
 assert.equal(s.pairs,2);assert.equal(s.actors,1);assert.equal(s.minutes,60);
 assert.match(s.fingerprint,/^[a-f0-9]{64}$/);assert(s.saveBytes>0);
 assert(s.advanceRatioMedian>0);assert.deepEqual(s.samples.map(x=>x.order),['base-head','head-base']);
});

test('paired benchmark retains controls and covers both integrated 100 NPC policies',()=>{
 assert.deepEqual(pairedScenarios,['solo','independent:32','25:jobs','25:jobs:social','50:jobs','50:jobs:social','100:jobs','100:jobs:social']);
});

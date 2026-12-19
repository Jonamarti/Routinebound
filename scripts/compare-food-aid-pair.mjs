// Compare observed economics, not different engine bookkeeping or timing.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
const [scenario, aid] = process.argv.slice(2);
assert(['default', 'stress'].includes(scenario) && ['off', 'reserves', 'bank'].includes(aid));
const dir = 'monthly-economy-results';
const fileFor = mode => `${mode}-100-${scenario}-${aid}.json`;
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const observation = ({ saveBytes: _saveBytes, ...rest }) => rest;
const fields = [ 'stressed', 'decisionPolicy', 'decisions', 'blockage', 'actors' ];
const check = (r, mode, days, sha) => {
  assert.deepEqual([r.sha, r.mode, r.npcs, r.scenario, r.aid, r.days], [sha, mode, 100, scenario, aid, days]);
  assert.equal(r.complete, true);
  assert.deepEqual(r.errors, []);
  assert.equal(r.daily.length, days + 1);
  assert.equal(Object.keys(r.actors).length, 101);
  r.daily.forEach((v, i) => assert.equal(v.minute, 1440 * i));
};
const jobs = ['granular','hybrid'].map(mode => read(`${dir}/${fileFor(mode)}`));
const [a,b] = jobs;
jobs.forEach((r, i) => check(r, ['granular','hybrid'][i], 90, process.env.GITHUB_SHA ?? a.sha));
for (const k of fields) assert.deepEqual(a[k], b[k], 'cross-engine ' + k);
a.daily.forEach((r, i) => assert.deepEqual(observation(r), observation(b.daily[i]), 'cross-engine day ' + i));
let stressPrefixDays = null;
if (scenario === 'stress') {
  const sha='26e18aa7d9889384ca5f387b456a9e03270a94e5';
  for (const r of jobs) {
    const old = read(`controls/food-aid-audit-${r.mode}-${aid}/${fileFor(r.mode)}`);
    check(old,r.mode,35,sha);
    assert.deepEqual(old.stressed,r.stressed);
    old.daily.forEach((v,i)=>assert.deepEqual(observation(v),observation(r.daily[i]),r.mode+' historical day '+i));
  }
  stressPrefixDays = 35;
}
const stats = Object.entries(a.actors);
const half = {
  scenario, aid, parityDays: 90, stressPrefixDays,
  checkpoints: a.daily.filter(r=>[0,14,30,35,60,90].includes(r.day)).map(observation),
  everSampledHunger: stats.filter(([,x])=>x.firstHunger!==null).length,
  everSampledZeroHealth: stats.filter(([,x])=>x.firstZeroHealth!==null).length,
  alex: a.actors.p,
};
writeFileSync(`${dir}/comparison-${scenario}-${aid}.json`,JSON.stringify(half,null,2)+'\n');
console.log('FOOD_AID_PAIRED '+JSON.stringify(half));

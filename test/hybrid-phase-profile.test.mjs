import test from 'node:test';
import assert from 'node:assert/strict';
import {profileIndexedHybrid,summarizeIndexedDispatchProfile} from '../scripts/profile-indexed-hybrid.mjs';

test('indexed hybrid profile accounts for every real boundary and phase without changing the fixture',()=>{
 const r=profileIndexedHybrid({npcs:4,mode:'deferred',repeats:1});
 assert.equal(r.metrics.boundaries,96);
 assert.equal(r.metrics.actorMinutes,5760);
 assert.equal(r.metrics.planRows,388);
 assert.match(r.fingerprint,/^[a-f0-9]{64}$/);
 const phases=Object.fromEntries(r.phases.map(p=>[p.name,p]));
 assert.equal(phases.advanceIndexedSocial.calls,96);
 for(const k of ['socialView','indexedContacts','reconcileDetail','applyDetailPlan'])assert.equal(phases[k].calls,97);
 assert.equal(phases.setup.calls,1);
 assert.equal(phases.verification.calls,98);
 for(const p of r.phases){
  assert(Number.isFinite(p.wallMedianMs)&&p.wallMedianMs>=0);
  assert(Number.isFinite(p.cpuMedianMs)&&p.cpuMedianMs>=0);
 }
 assert(r.coreWallMedianMs>0);
 const sum=r.phases.reduce((s,p)=>s+(p.coreWallSharePercent??0),0);
 assert(Math.abs(sum-100)<.01);
 console.log('HYBRID_PHASE_PROFILE_SMOKE '+JSON.stringify(r));
});
test('indexed hybrid phase profile refuses unsupported real population and invalid options',()=>{
 assert.throws(()=>profileIndexedHybrid({npcs:250}),/Unsupported/);
 assert.throws(()=>profileIndexedHybrid({mode:'unknown'}),/Unknown/);
 assert.throws(()=>profileIndexedHybrid({repeats:0}),/Invalid repeats/);
});

test('dispatch CPU attribution only counts leaf stacks inside the indexed advance and keeps unknown samples separate',()=>{
 const frame=(id,functionName,url,children=[])=>({id,callFrame:{functionName,url},children});
 const r=summarizeIndexedDispatchProfile({startTime:0,endTime:5000,nodes:[
  frame(1,'(root)','',[2,5,6]),
  frame(2,'advanceIndexedSocial','file:///repo/web/application/hybrid-transition-lab.mjs',[3,4]),
  frame(3,'stageHybrid','file:///repo/web/application/hybrid-transition-lab.mjs'),
  frame(4,'settle','file:///repo/web/application/compact-routine.mjs'),
  frame(5,'reconcile','file:///repo/web/application/hybrid-dynamic-detail.mjs'),
  frame(6,'(garbage collector)','')
 ],samples:[3,4,5,6,2],timeDeltas:[1000,1200,900,800,1100]});
 assert.equal(r.sampleCount,5);assert.equal(r.dispatchSamples,3);
 assert.equal(r.allSampledUs,5000);assert.equal(r.dispatchSampledUs,3300);
 assert.deepEqual(r.modules,[
  {source:'web/application/hybrid-transition-lab.mjs',samples:2,sampledUs:2100},
  {source:'web/application/compact-routine.mjs',samples:1,sampledUs:1200}
 ]);
 assert.equal(r.functions[0].function,'settle');
 assert(!r.functions.some(f=>f.function==='reconcile'));
 const empty=summarizeIndexedDispatchProfile({startTime:0,endTime:0,nodes:[]});
 assert.equal(empty.dispatchSamples,0);assert.deepEqual(empty.modules,[]);
});

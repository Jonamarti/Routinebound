import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {measureOwnedProjectionCase} from '../scripts/audit-owned-projection.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
function fixture(){
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week:weekOf('rest')});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place='park';n.mobility.position={node:'park'};n.week=weekOf('social');}
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}
function make(s,reuseOwnedProjection){
 const l=createHybridPlayerTransactionLab(s,{deferQuietSleep:true,reuseDetailedDrafts:true,reuseOwnedProjection});
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 return l;
}
function step(labs,c){
 const rs=labs.map(l=>l.execute(c));assert(rs.every(r=>r.ok),rs.map(r=>r.code).join(','));
 const normalized=rs.map(r=>{
  const copy=structuredClone(r);
  if(copy.populationAdvance?.metrics)delete copy.populationAdvance.metrics.ownedProjection;
  return copy;
 });
 assert.deepEqual(normalized[0],normalized[1]);
 assert.deepEqual(labs[0].inspectRepresentations(),labs[1].inspectRepresentations());
 assert.deepEqual(labs[0].socialView(),labs[1].socialView());
 return rs;
}
function stats(r){return r.populationAdvance.metrics.ownedProjection;}
const checkpoint=l=>({save:l.saveCanonical(),registry:l.inspectRepresentations(),social:l.socialView()});

test('one projection is reused across actual invitation authorization and publication, with no change in facts',()=>{
 const s=fixture(),labs=[make(s,false),make(s,true)];
 step(labs,{type:'initiative.configure',enabled:true});
 const rs=step(labs,{type:'routine.advance',minutes:30});
 assert.equal(rs[0].code,'INVITATION_PENDING');
 assert.equal(rs[0].elapsed,15);
 assert.equal(stats(rs[0]).materialized,8);assert.equal(stats(rs[1]).materialized,4);
 assert.equal(stats(rs[1]).reused,4);assert.equal(stats(rs[1]).skippedScans,0);
 step(labs,{type:'initiative.respond',accept:true});
 const later=step(labs,{type:'routine.advance',minutes:30});
 assert(stats(later[1]).skippedScans>0);
 assert(stats(later[1]).materialized<stats(later[0]).materialized);
 assert.equal(labs[0].saveCanonical(),labs[1].saveCanonical());
});
test('a due scan without player offer reprojects exactly the participants of new NPC matches',()=>{
 // Alex is at a different stationary place, but all four NPCs are
 // available at the park and at least one pair must be matched.
 const s=fixture();s.place='work';s.mobility.position={node:'work'};
 const labs=[make(s,false),make(s,true)];
 step(labs,{type:'initiative.configure',enabled:true});
 const rs=step(labs,{type:'routine.advance',minutes:15});
 assert.equal(rs[0].code,'OK');
 const pairs=rs[0].populationAdvance.started;assert(pairs.length>0);
 const changed=pairs.flatMap(x=>x.participants).length;
 assert.equal(stats(rs[0]).materialized,8);
 assert.equal(stats(rs[1]).materialized,4+changed);
 assert.equal(stats(rs[1]).reused,4-changed);
 assert.equal(labs[0].saveCanonical(),labs[1].saveCanonical());
});
test('projection cache is prefix-local and rollback retains leases, clocks and reservations',()=>{
 const s=benchmarkWorld({npcs:10,social:true}),labs=[make(s,false),make(s,true)];
 step(labs,{type:'initiative.configure',enabled:true});
 step(labs,{type:'routine.advance',minutes:30});
 const before=labs.map(checkpoint),command={type:'routine.advance',minutes:30};
 for(const [k,l] of labs.entries()){
  assert.throws(()=>l.execute(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
  assert.deepEqual(checkpoint(l),before[k]);
 }
 const rs=step(labs,command);
 assert(stats(rs[1]).materialized<=stats(rs[0]).materialized);
 assert.equal(labs[0].saveCanonical(),labs[1].saveCanonical());
});
test('integrated paired audit counts actual actor-minutes, save/reload and exact trace, not just NPC core',()=>{
 const a=measureOwnedProjectionCase({npcs:4,minutes:60,reuseOwnedProjection:false});
 const b=measureOwnedProjectionCase({npcs:4,minutes:60,reuseOwnedProjection:true});
 assert.equal(a.fingerprint,b.fingerprint);assert.equal(a.finalFingerprint,b.finalFingerprint);
 assert.equal(a.actorMinutes,240);assert.equal(b.actorMinutes,240);
 assert.equal(a.saveBytes,b.saveBytes);
 assert(b.projection.materialized<=a.projection.materialized);
 for(const r of [a,b]){
  assert(r.commandWallMs>0&&r.peakRssKiB>0&&r.saveMs>=0&&r.loadMs>=0);
  assert(r.commandP95Ms<=r.commandMaxMs);
 }
});

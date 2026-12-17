import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {measureOwnedProjectionCase} from '../scripts/audit-owned-projection.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r;};
const make=(s,batchOwnedProjection,profileOwned=false)=>{
 const l=createHybridPlayerTransactionLab(s,{deferQuietSleep:true,reuseDetailedDrafts:true,batchOwnedProjection,profileOwned});
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 return l;
};
const checkpoint=l=>({raw:l.saveCanonical(),registry:l.inspectRepresentations(),social:l.socialView()});
function step(labs,c){
 const rs=labs.map(l=>l.execute(c));assert(rs.every(r=>r.ok),rs.map(r=>r.code).join(','));
 const normalized=rs.map(({ownedProfile,...r})=>r);
 assert.deepEqual(normalized[0],normalized[1]);assert.deepEqual(checkpoint(labs[0]),checkpoint(labs[1]));
 return rs;
}
function socialFixture(){
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week:weekOf('rest')});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place='park';n.mobility.position={node:'park'};n.week=weekOf('social');}
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}

test('batch clone preserves exact initiative, reservation, trace and save across multiple boundaries',()=>{
 const s=socialFixture(),labs=[make(s,false),make(s,true)];
 step(labs,{type:'initiative.configure',enabled:true});
 const offered=step(labs,{type:'routine.advance',minutes:30});
 assert.equal(offered[0].code,'INVITATION_PENDING');
 step(labs,{type:'initiative.respond',accept:true});
 step(labs,{type:'routine.advance',minutes:45});
 step(labs,{type:'initiative.configure',enabled:false});
 step(labs,{type:'routine.advance',minutes:60});
});
test('one clone per compact actor does not alias shared agenda templates or sibling outputs',()=>{
 const s=benchmarkWorld({npcs:100,social:true,studentJobs:true}),labs=[make(s,false),make(s,true)];
 const results=step(labs,{type:'routine.advance',minutes:30});
 assert(labs[1].inspectRepresentations().residents.some(e=>e.sleepLease));
 const out=results[1].state,ids=activePopulationIds(out.population),before=checkpoint(labs[1]);
 const weeks=ids.map(id=>out.population.actors[id].week);
 assert.equal(new Set(weeks).size,ids.length);
 assert.equal(new Set(weeks.flat()).size,ids.length*7);
 out.population.actors[ids[0]].week[0][0]='rest';
 out.population.actors[ids[0]].needs.energy=0;
 assert.deepEqual(checkpoint(labs[1]),before);
 const reopened=loadHybridPlayerTransactionLab(before.raw,{batchOwnedProjection:true});
 assert.equal(reopened.saveCanonical(),before.raw);
});
test('command profiling is detached, survives rollback and never changes committed facts',()=>{
 const s=benchmarkWorld({npcs:10,social:true}),labs=[make(s,false),make(s,true,true)];
 const rs=step(labs,{type:'routine.advance',minutes:30}),profile=rs[1].ownedProfile;
 assert(profile.wallMs>0&&profile.phases.projection>0&&profile.phases.worldValidation>0&&profile.phases.npcDispatch>0);
 assert(profile.unattributedMs>=0);
 assert(!rs[0].ownedProfile);
 const before=checkpoint(labs[1]);
 profile.phases.projection=-1;
 assert.throws(()=>labs[1].execute({type:'routine.advance',minutes:45},{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(labs[1]),before);
 const next=step(labs,{type:'routine.advance',minutes:45});
 assert(next[1].ownedProfile.phases.projection>0);
});
test('paired integrated profiling preserves exact command trace and reports disjoint major phases',()=>{
 const opts={npcs:4,minutes:60,reuseOwnedProjection:true,profileOwned:true};
 const a=measureOwnedProjectionCase({...opts,batchOwnedProjection:false}),b=measureOwnedProjectionCase({...opts,batchOwnedProjection:true});
 for(const k of ['fingerprint','finalFingerprint','actorMinutes','saveBytes'])assert.equal(a[k],b[k]);
 assert.deepEqual(a.projection,b.projection);
 for(const r of [a,b]){
  for(const k of ['projection','worldValidation','npcDispatch','playerKernel','detachedResponse','unattributed'])assert(r.phaseMs[k]>=0,k);
  assert(r.phaseMs.projection>0&&r.phaseMs.worldValidation>0&&r.phaseMs.npcDispatch>0);
  assert(Object.values(r.phaseMs).reduce((x,y)=>x+y,0)<=r.commandWallMs+1);
 }
});

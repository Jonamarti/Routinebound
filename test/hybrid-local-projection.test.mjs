import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {createWorldSpatialIndex} from '../web/application/npc-spatial-index.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {measureOwnedProjectionCase} from '../scripts/audit-owned-projection.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const make=(s,leanOwnedProjection)=>{
 const l=createHybridPlayerTransactionLab(s,{deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection});
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 return l;
};
const checkpoint=l=>({raw:l.saveCanonical(),registry:l.inspectRepresentations(),social:l.socialView(),encounters:l.playerEncounterView()});
function step(labs,c){
 const rs=labs.map(l=>l.execute(c));assert(rs.every(r=>r.ok),rs.map(r=>r.code).join(','));
 const normalized=rs.map(r=>{
  const copy=structuredClone(r);
  if(copy.populationAdvance?.metrics)delete copy.populationAdvance.metrics.ownedProjection;
  return copy;
 });
 assert.deepEqual(normalized[0],normalized[1]);assert.deepEqual(checkpoint(labs[0]),checkpoint(labs[1]));
 for(const r of rs)assert(validateMinuteGame(r.state));
 return rs;
}
function fixture(playerPlace='park',npcPlace='park'){
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:playerPlace,minute:1200,week:weekOf('rest')});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place=npcPlace;n.mobility.position={node:npcPlace};n.week=weekOf('social');}
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}
const stats=r=>r.populationAdvance.metrics.ownedProjection;

test('remote stationary actors are not projected for player consent; actual NPC matches remain unchanged',()=>{
 const s=fixture('work','park'),labs=[make(s,false),make(s,true)];
 step(labs,{type:'initiative.configure',enabled:true});
 const rs=step(labs,{type:'routine.advance',minutes:15});
 assert.equal(rs[0].code,'OK');
 assert(rs[0].populationAdvance.started.length>0);
 assert.equal(stats(rs[1]).localCandidates,0);
 assert.equal(stats(rs[1]).materialized,4);
 assert.equal(stats(rs[1]).reused,0);
 assert(stats(rs[0]).materialized>stats(rs[1]).materialized);
});
test('private apartment candidate set matches canonical perception and never reveals other residents',()=>{
 const s=fixture('home','home');
 // Social is a scheduled activity at the park, so the old fixture
 // made residents leave home before the invitation boundary. Explicit
 // leisure at home tests privacy and actual consent, not a false offer.
 for(const n of Object.values(s.population.actors))n.week=weekOf('rest');
 const idx=createWorldSpatialIndex(s),home=npcIdentity('p').home;
 const before=idx.metrics(),ids=localNpcContacts(s).filter(c=>c.context==='place').map(c=>c.id);
 assert.deepEqual(idx.stationaryIds(s,home),ids);assert.deepEqual(idx.metrics(),before);
 assert(ids.length>0&&ids.length<4);assert(!ids.includes('n2'));
 const labs=[make(s,false),make(s,true)];
 step(labs,{type:'initiative.configure',enabled:true});
 const rs=step(labs,{type:'routine.advance',minutes:15});
 assert.equal(rs[0].code,'INVITATION_PENDING');
 assert(ids.includes(rs[1].state.initiative.pending.npcId));
 assert.equal(stats(rs[1]).localCandidates,ids.length);
 assert(stats(rs[1]).consolidatedChecks>0);
 step(labs,{type:'initiative.respond',accept:true});
 step(labs,{type:'routine.advance',minutes:15});
});
test('actual arrival, rather than a remote relationship, enables local initiative',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1140,week:weekOf('rest')});
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const labs=[make(s,false),make(s,true)];
 step(labs,{type:'initiative.configure',enabled:true});
 const before=step(labs,{type:'routine.advance',minutes:10});
 assert.equal(npcActor(before[1].state,'f').place,null);
 assert(!before[1].state.initiative.pending);
 const arrived=step(labs,{type:'routine.advance',minutes:5});
 assert.equal(arrived[1].code,'INVITATION_PENDING');
 assert.equal(arrived[1].state.initiative.pending.npcId,'f');
 assert.equal(npcActor(arrived[1].state,'f').place,'park');
 assert(stats(arrived[1]).localCandidates>0);
 step(labs,{type:'initiative.respond',accept:false});
});
test('final owning validation consolidates private compact checks without changing saves, aliases or rollback',()=>{
 const s=benchmarkWorld({npcs:100,social:true,studentJobs:true}),labs=[make(s,false),make(s,true)];
 const results=step(labs,{type:'routine.advance',minutes:30});
 assert.equal(stats(results[0]).consolidatedChecks,0);
 assert(stats(results[1]).consolidatedChecks>0);
 assert(labs[1].inspectRepresentations().residents.some(e=>e.sleepLease));
 const before=checkpoint(labs[1]),out=results[1].state,ids=activePopulationIds(out.population);
 assert.equal(new Set(ids.map(id=>out.population.actors[id].week)).size,ids.length);
 assert.equal(new Set(ids.flatMap(id=>out.population.actors[id].week)).size,ids.length*7);
 out.population.actors[ids[0]].week[0][0]='rest';out.population.actors[ids[0]].moneyCents='0';
 assert.deepEqual(checkpoint(labs[1]),before);
 assert.throws(()=>labs[1].execute({type:'routine.advance',minutes:45},{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(labs[1]),before);
 step(labs,{type:'routine.advance',minutes:45});
 const raw=labs[1].saveCanonical();
 assert.equal(loadHybridPlayerTransactionLab(raw,{leanOwnedProjection:true}).saveCanonical(),raw);
 const invalid=JSON.parse(raw);invalid.population.actors[ids[0]].week[0][0]='not-an-activity';
 assert.throws(()=>loadHybridPlayerTransactionLab(JSON.stringify(invalid),{leanOwnedProjection:true}));
});
test('paired audit preserves exact integrated traces and counts consolidated validation work',()=>{
 const opts={npcs:10,minutes:60,profileOwned:true};
 const a=measureOwnedProjectionCase({...opts,leanOwnedProjection:false}),b=measureOwnedProjectionCase({...opts,leanOwnedProjection:true});
 for(const k of ['fingerprint','finalFingerprint','actorMinutes','saveBytes'])assert.equal(a[k],b[k]);
 assert.equal(a.projection.consolidatedChecks,0);
 assert(b.projection.consolidatedChecks>0);
 assert(b.projection.materialized<=a.projection.materialized);
 assert(b.phaseMs.worldValidation>0);
});

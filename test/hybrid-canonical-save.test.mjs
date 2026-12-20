import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {npcSocialSessions} from '../web/domain/npc-social-state.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';

const options={deferQuietSleep:true,reuseDetailedDrafts:true};
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const exec=(l,c)=>{const r=l.execute(c);assert(r.ok,r.code+': '+r.error);return r;};
const advance=(l,minutes)=>exec(l,{type:'routine.advance',minutes});
function fixture({place='park',minute=1200,id='rest',profile='learning'}={}){
 let s=createMinuteGame({profile,walking:true,population:true,place,minute,week:weekOf(id)});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place=place;n.mobility.position={node:place};n.week=weekOf(id);}
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}
function makeLab(s){
 const l=createHybridPlayerTransactionLab(s,options);
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 return l;
}
const checkpoint=l=>({world:l.snapshot(),registry:l.inspectRepresentations(),social:l.socialView(),encounters:l.playerEncounterView()});
function save(l){
 const before=checkpoint(l),raw=l.saveCanonical(),canonical=loadMinuteGame(raw);
 assert.equal(canonical.version,'minute-lab-2');
 assert.deepEqual(canonical,before.world);
 assert.deepEqual(checkpoint(l),before);
 assert.equal(l.saveCanonical(),raw);
 return raw;
}
function reopen(l){
 const raw=save(l),next=loadHybridPlayerTransactionLab(raw,options);
 assert.deepEqual(next.snapshot(),l.snapshot());
 for(const id of activePopulationIds(next.snapshot().population))assert.equal(next.view(id).lod,1);
 assert.deepEqual(new Set(next.socialView().reserved),new Set(l.socialView().reserved));
 return next;
}
// At a materialized boundary compare the same detailed epoch, not two
// different numerical learning algorithms after one changes LOD.
function normalize(l){
 const s=l.snapshot();l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:activePopulationIds(s.population),lod2:[],lod3:[],lod4:[]});
}
function sameContinuation(l,next,commands){
 normalize(l);
 for(const command of commands){
  const before=l.snapshot(),expected=run(before,command);
  const a=exec(l,command),b=exec(next,command);
  assert.deepEqual(a.state,b.state);
  assert.deepEqual(a.state,expected.state);
  assert.deepEqual(a.receipts,b.receipts);
  assert.deepEqual(a.encounterCompleted??null,expected.encounterCompleted??null);
  assert.deepEqual(a.npcEncountersCompleted??[],expected.npcEncountersCompleted??[]);
 }
}

test('materialize pending sleep leases at 4/10/100 NPC without consuming a second minute, receipt or changing LOD',()=>{
 for(const npcs of [4,10,100]){
  const l=makeLab(benchmarkWorld({npcs,social:true,studentJobs:npcs===100}));
  advance(l,30);
  assert(l.inspectRepresentations().residents.some(e=>e.sleepLease),'fixture needs deferred sleep');
  const restored=reopen(l);
  assert.deepEqual(restored.snapshot(),loadMinuteGame(l.saveCanonical()));
  sameContinuation(l,restored,[{type:'routine.advance',minutes:17},{type:'routine.advance',minutes:13}]);
 }
});

test('save and restore simultaneous player and NPC reservations at an unaligned minute',()=>{
 const s=fixture();
 for(const id of activePopulationIds(s.population))if(id!=='m')s.population.actors[id].week=weekOf('social');
 const l=makeLab(s);
 advance(l,10);exec(l,{type:'encounter.start',npcId:'m',duration:15});advance(l,5);advance(l,3);
 const prior=l.snapshot(),pair=npcSocialSessions(prior.npcSocial)[0];assert(pair);
 const restored=reopen(l);
 for(const id of ['m',...pair.participants])assert(restored.view(id).pinned);
 sameContinuation(l,restored,[{type:'routine.advance',minutes:7},{type:'routine.advance',minutes:1}]);
 const done=restored.snapshot();assert.equal(done.encounters.history.m.minutes,15);
 assert.equal(done.encounters.history.m.sessions,1);assert.deepEqual(restored.socialView().reserved,[]);
});

test('save while working and talking retains both independent wallets and secondary duration',()=>{
 const l=makeLab(fixture({place:'work',minute:540,id:'work'}));
 exec(l,{type:'activity.start',id:'work',duration:60});advance(l,1);
 exec(l,{type:'encounter.start',npcId:'m',duration:10,mode:'secondary'});advance(l,3);
 const before=l.snapshot(),restored=reopen(l);
 assert.equal(restored.snapshot().timeline.activity.secondary.end,551);
 sameContinuation(l,restored,[{type:'routine.advance',minutes:7},{type:'routine.advance',minutes:8}]);
 const done=restored.snapshot();
 assert.equal(BigInt(done.moneyCents)-BigInt(before.moneyCents),225n);
 assert.equal(BigInt(npcActor(done,'m').moneyCents)-BigInt(npcActor(before,'m').moneyCents),225n);
 assert.equal(done.encounters.history.m.minutes,10);
});

test('pending invitation survives export/import and an accepted or rejected answer without duplicate contact',()=>{
 const s=fixture();
 for(const id of activePopulationIds(s.population))s.population.actors[id].week=weekOf('social');
 const l=makeLab(s);
 exec(l,{type:'initiative.configure',enabled:true});
 const offer=advance(l,30);assert.equal(offer.code,'INVITATION_PENDING');
 const raw=save(l),yes=loadHybridPlayerTransactionLab(raw,options),no=loadHybridPlayerTransactionLab(raw,options);
 for(const next of [yes,no]){
  const pause=advance(next,30);assert.equal(pause.elapsed,0);assert.equal(pause.code,'INVITATION_PENDING');
  assert.deepEqual(next.snapshot(),offer.state);
 }
 const answer=exec(yes,{type:'initiative.respond',accept:true});
 assert(answer.state.encounters.active);assert(yes.view(offer.state.initiative.pending.npcId).pinned);
 advance(yes,15);
 assert.equal(yes.snapshot().encounters.history[offer.state.initiative.pending.npcId].sessions,1);
 exec(no,{type:'initiative.respond',accept:false});
 assert.deepEqual(no.playerEncounterView().history,{});
 assert.deepEqual(l.snapshot(),offer.state);
});

test('event pause and travel expiry are rebuilt from committed state rather than diagnostic caches',()=>{
 const s=fixture({place:'school',minute:600,id:'study',profile:'full'});
 s.skills.coding=4.99;s.memory.coding=4.99;
 s.population.actors.m.week=weekOf('work');
 const l=makeLab(s);
 exec(l,{type:'activity.start',id:'study',duration:60});
 const interrupted=advance(l,15);assert.equal(interrupted.code,'EVENT_PENDING');
 assert.equal(npcActor(interrupted.state,'m').timeline.activity.id,'travel');
 const restored=reopen(l);
 assert.equal(restored.socialView().nextArrival,l.socialView().nextArrival);
 sameContinuation(l,restored,[{type:'routine.advance',minutes:10},{type:'event.resolve',accept:true},{type:'routine.advance',minutes:30}]);
});

test('malformed saves, forged reservations, unsupported old worlds and diagnostic JSON never replace the owner',()=>{
 const l=makeLab(fixture());exec(l,{type:'encounter.start',npcId:'m',duration:10});advance(l,3);
 const raw=save(l),before=checkpoint(l);
 const malformed=[['truncated JSON',raw.slice(0,-1)],['diagnostics',JSON.stringify(l.inspectRepresentations())],['no population',JSON.stringify(createMinuteGame())]];
 for(const [name,mutate] of [
  ['orphaned reservation',s=>delete s.encounters],
  ['mismatched duration',s=>s.population.actors.m.activity.end++],
  ['noncanonical cents',s=>s.population.actors.m.moneyCents='-01'],
  ['out of range cents',s=>s.population.actors.m.moneyCents='900719925474099200'],
  ['unsupported version',s=>s.version='hybrid-v999']
 ]){
  const forged=JSON.parse(raw);mutate(forged);malformed.push([name,JSON.stringify(forged)]);
 }
 for(const [name,data] of malformed){assert.throws(()=>loadHybridPlayerTransactionLab(data,options),name);assert.deepEqual(checkpoint(l),before);}
 // Canonical money uses SIGNED cents. Housing can create debt: it is
 // a valid saved fact, not corruption and not a balance to clamp.
 const debt=JSON.parse(raw);debt.population.actors.m.moneyCents='-1';
 assert.deepEqual(loadHybridPlayerTransactionLab(JSON.stringify(debt),options).snapshot(),debt);
 assert.deepEqual(checkpoint(l),before);
 // An older ordinary minute save is still valid in the canonical engine;
 // reentry cannot silently enable an absent/disabled social policy.
 const old=createMinuteGame({walking:true,population:true});
 const oldRaw=JSON.stringify(old);assert.deepEqual(loadMinuteGame(oldRaw),old);
 assert.throws(()=>loadHybridPlayerTransactionLab(oldRaw,options),{code:'HYBRID_CANONICAL_REENTRY_UNSUPPORTED'});
 assert.deepEqual(checkpoint(l),before);
});

test('explicit precommit fallback and handoff retire the owner only on success',()=>{
 const l=makeLab(fixture());advance(l,3);
 const before=checkpoint(l);
 assert.throws(()=>l.fallbackCanonical({type:'routine.advance',minutes:1}),{code:'HYBRID_FALLBACK_UNSUPPORTED_COMMAND'});
 const bad=l.fallbackCanonical({type:'hydration.configure',enabled:'yes'});assert.equal(bad.ok,false);
 assert.deepEqual(checkpoint(l),before);
 const command={type:'hydration.configure',enabled:true};
 assert.throws(()=>l.fallbackCanonical(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(l),before);
 const expected=run(before.world,command),result=l.fallbackCanonical(command);
 assert.deepEqual(result,expected);
 assert.throws(()=>l.execute({type:'routine.advance',minutes:1}),{code:'HYBRID_OWNER_RETIRED'});
 assert.throws(()=>l.saveCanonical(),{code:'HYBRID_OWNER_RETIRED'});
 const next=loadHybridPlayerTransactionLab(JSON.stringify(result.state),options);
 const saved=save(next),canonical=next.handoffCanonical();
 assert.deepEqual(canonical,loadMinuteGame(saved));
 assert.throws(()=>next.snapshot(),{code:'HYBRID_OWNER_RETIRED'});
 assert.throws(()=>next.handoffCanonical(),{code:'HYBRID_OWNER_RETIRED'});
 assert(run(canonical,{type:'routine.advance',minutes:1}).ok);
});

test('a bus trip keeps its paid boarding boundary and exact position after hybrid restore',()=>{
 const l=makeLab(fixture({place:'home',minute:345,id:'rest',profile:'learning'}));
 const ride={type:'activity.start',id:'travel',destination:'park',mode:'bus'};
 const trip=exec(l,ride).state;
 assert.equal(trip.timeline.activity.route.arrivalMinute,374);
 const ten={type:'advance',minutes:15};
 const waited=exec(l,ten);
 assert.equal(waited.state.timeline.minute,360);
 assert.equal(waited.state.timeline.activity.transitFarePaid,false);
 assert.equal(waited.state.moneyCents,'45000');
 assert.deepEqual(waited.receipts,[]);
 const before=reopen(l);normalize(l);
 const one={type:'advance',minutes:1};
 const canonicalBoard=run(loadMinuteGame(before.saveCanonical()),one);
 const loadedBoard=exec(before,one), continuousBoard=exec(l,one);
 assert.deepEqual(loadedBoard.state,canonicalBoard.state);
 assert.deepEqual(continuousBoard.state,loadedBoard.state);
 assert.equal(loadedBoard.state.timeline.activity.transitFarePaid,true);
 assert.equal(loadedBoard.state.moneyCents,'44850');
 assert.deepEqual(loadedBoard.receipts,canonicalBoard.receipts);
 assert.deepEqual(loadedBoard.receipts.filter(r=>r.reason==='transport.fare').map(r=>[r.target,r.deltaCents]),[['L1','-150']]);
 const after=reopen(before);normalize(before);normalize(l);
 for(const owner of [after,before,l]){
  const durable=checkpoint(owner);
  const cancel=owner.execute({type:'activity.cancel'});
  assert.equal(cancel.ok,false);assert.equal(cancel.code,'BUS_IN_MOTION');
  assert.deepEqual(checkpoint(owner),durable);
 }
 const rest={type:'advance',minutes:13};
 const canonicalArrival=run(loadMinuteGame(after.saveCanonical()),rest);
 const arrived=exec(after,rest), withoutSecondReload=exec(before,rest), continuous=exec(l,rest);
 assert.deepEqual(arrived.state,canonicalArrival.state);
 assert.deepEqual(arrived.state,withoutSecondReload.state);
 assert.deepEqual(arrived.state,continuous.state);
 assert.equal(arrived.state.timeline.minute,374);
 assert.equal(arrived.state.place,'park');
 assert.deepEqual(arrived.state.mobility.position,{node:'park'});
 assert.equal(arrived.state.moneyCents,'44850');
 assert.equal(arrived.receipts.filter(r=>r.reason==='transport.fare').length,0);
 assert.deepEqual(arrived.travelMeters,canonicalArrival.travelMeters);
 assert.deepEqual(arrived.transitMinutes,canonicalArrival.transitMinutes);
 assert.deepEqual(arrived.travelMeters,{walk:640,bike:0,car:0,bus:1280});
 assert.deepEqual(arrived.transitMinutes,{walk:8,wait:0,ride:5});
});

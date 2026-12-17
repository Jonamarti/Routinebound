import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {measureOwnedObservationCase} from '../scripts/audit-owned-observation.mjs';

const opts={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true};
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
function fixture({place='park',minute=1200,id='rest',profile='learning'}={}){
 let s=createMinuteGame({profile,walking:true,population:true,place,minute,week:weekOf(id)});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place=place;n.mobility.position={node:place};n.week=weekOf(id);}
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}
function make(s){
 const l=createHybridPlayerTransactionLab(s,opts);
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 return l;
}
function expectedObservation(s){
 const {population,npcSocial,relationships,encounters,...player}=s;
 return {kind:'hybrid-observation-v1',minute:s.timeline.minute,player,encounters:encounters??{active:null,history:{}},contacts:localNpcContacts(s)};
}
function visibleReport({state,populationAdvance,npcReports,npcEncountersCompleted,promotions,...rest}){return rest;}
const checkpoint=l=>({raw:l.saveCanonical(),registry:l.inspectRepresentations(),social:l.socialView(),encounters:l.playerEncounterView()});
function step(labs,c,ok=true){
 const a=labs[0].execute(c),b=labs[1].executeObserved(c);
 assert.equal(a.ok,ok,a.code);assert.equal(b.ok,ok,b.code);
 const {observation,...report}=b;
 assert.deepEqual(report,visibleReport(a));
 assert.deepEqual(observation,expectedObservation(a.state));
 assert.deepEqual(labs[1].observe(),observation);
 assert.deepEqual(checkpoint(labs[0]),checkpoint(labs[1]));
 assert(validateMinuteGame(labs[1].snapshot()));
 return b;
}
function rollback(l,c){
 const before=checkpoint(l);
 assert.throws(()=>l.executeObserved(c,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(l),before);
}

test('observations obey apartment privacy, identity discovery and detached neutral reads',()=>{
 const s=fixture({place:'home'}),l=make(s),before=checkpoint(l),o=l.observe();
 assert.deepEqual(o,expectedObservation(s));assert(o.contacts.length>0&&o.contacts.length<4);
 assert(!o.contacts.some(c=>c.id==='n2'));
 assert(!Object.hasOwn(o.player,'population')&&!Object.hasOwn(o.player,'relationships'));
 assert.throws(()=>loadMinuteGame(JSON.stringify(o)));
 o.player.week[0][0]='sleep';o.contacts[0].position.node='park';o.encounters.history.m={minutes:99};
 assert.deepEqual(checkpoint(l),before);assert.deepEqual(l.observe(),expectedObservation(s));
 const publicWorld=fixture(),p=make(publicWorld),contacts=p.observe().contacts;
 assert.deepEqual(contacts,localNpcContacts(publicWorld));assert(contacts.some(c=>c.id==='n2'));
});

test('observed advances and full advances have identical world, paid secondary conversation and late rollback',()=>{
 const labs=[make(fixture({place:'work',minute:540,id:'work'})),make(fixture({place:'work',minute:540,id:'work'}))];
 step(labs,{type:'activity.start',id:'work',duration:60});step(labs,{type:'routine.advance',minutes:1});
 step(labs,{type:'encounter.start',npcId:'m',duration:10,mode:'secondary'});
 const c={type:'routine.advance',minutes:45};
 rollback(labs[1],c);const r=step(labs,c);
 assert.equal(r.elapsed,45);assert.equal(r.paid,45);assert.equal(r.observation.encounters.history.m.minutes,10);
 assert.equal(r.observation.minute,586);
 assert(!Object.hasOwn(r,'state')&&!Object.hasOwn(r,'populationAdvance')&&!Object.hasOwn(r,'npcEncountersCompleted'));
});

test('local arrival, invitations, pauses, acceptance and rejection stay at the same actual minute',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1140,week:weekOf('rest')});
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const labs=[make(s),make(s)];
 step(labs,{type:'initiative.configure',enabled:true});
 const early=step(labs,{type:'routine.advance',minutes:10});
 assert(!early.observation.contacts.some(c=>c.id==='f'));
 const offer=step(labs,{type:'routine.advance',minutes:30});
 assert.equal(offer.code,'INVITATION_PENDING');assert.equal(offer.elapsed,5);
 assert.equal(offer.observation.player.initiative.pending.npcId,'f');
 const before=checkpoint(labs[1]),pause=step(labs,{type:'routine.advance',minutes:60});
 assert.equal(pause.elapsed,0);assert.deepEqual(checkpoint(labs[1]),before);
 step(labs,{type:'initiative.respond',accept:'yes'},false);
 rollback(labs[1],{type:'initiative.respond',accept:true});
 step(labs,{type:'initiative.respond',accept:true});
 const done=step(labs,{type:'routine.advance',minutes:30});
 assert.equal(done.observation.encounters.history.f.sessions,1);
});

test('private validation observes deferred sleep without publishing it or returning remote state',()=>{
 const s=benchmarkWorld({npcs:100,social:true,studentJobs:true}),labs=[make(s),make(s)];
 step(labs,{type:'routine.advance',minutes:30});
 assert(labs[1].inspectRepresentations().residents.some(e=>e.sleepLease));
 const before=checkpoint(labs[1]);
 for(const c of [{type:'routine.advance',minutes:0},{type:'neighborhood.expandScale',target:250}]){
  const r=step(labs,c,false);
  assert(!Object.hasOwn(r,'state'));assert.deepEqual(checkpoint(labs[1]),before);
 }
 rollback(labs[1],{type:'routine.advance',minutes:45});
 step(labs,{type:'routine.advance',minutes:45});
 const raw=labs[1].saveCanonical(),reloaded=loadHybridPlayerTransactionLab(raw,opts);
 assert.deepEqual(reloaded.observe(),labs[1].observe());
 assert.equal(reloaded.saveCanonical(),raw);
 const canonical=reloaded.handoffCanonical();
 assert.equal(JSON.stringify(canonical),raw);
 assert.throws(()=>reloaded.observe(),{code:'HYBRID_OWNER_RETIRED'});
 assert.throws(()=>reloaded.executeObserved({type:'routine.advance',minutes:1}),{code:'HYBRID_OWNER_RETIRED'});
});

test('observed street perception matches canonical moving contacts and event pauses',()=>{
 let s=fixture({place:'school',minute:600,id:'study',profile:'full'});
 s.skills.coding=4.99;s.memory.coding=4.99;s.population.actors.m.week=weekOf('work');
 const labs=[make(s),make(s)];
 step(labs,{type:'activity.start',id:'study',duration:60});
 const event=step(labs,{type:'routine.advance',minutes:15});
 assert.equal(event.code,'EVENT_PENDING');
 assert.equal(npcActor(labs[1].snapshot(),'m').timeline.activity.id,'travel');
 step(labs,{type:'routine.advance',minutes:5});step(labs,{type:'event.resolve',accept:false});
 step(labs,{type:'activity.cancel'});
 step(labs,{type:'activity.start',id:'travel',destination:'work'});
 step(labs,{type:'advance',minutes:1});
 assert.equal(labs[1].observe().player.place,null);
});
test('paired observed command audit verifies exact state and player report outside the command timer',()=>{
 const a=measureOwnedObservationCase({npcs:4,minutes:60,observed:false}),b=measureOwnedObservationCase({npcs:4,minutes:60,observed:true});
 for(const k of ['fingerprint','finalFingerprint','actorMinutes','saveBytes','offers','completed'])assert.equal(a[k],b[k]);
 assert.equal(b.actorMinutes,240);
 for(const r of [a,b])assert(r.commandWallMs>0&&r.auditSnapshotMs>0&&r.commandP95Ms<=r.commandMaxMs);
});

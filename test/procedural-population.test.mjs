import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,generatedNeighborhoodEnabled,npcActor,npcWeek,npcActivationMinute} from '../web/application/minute-population.mjs';
import {generatedIds,npcIdentity,playerKnowledge} from '../web/domain/npc-identities.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcSocialSessions,npcSocialHistories} from '../web/domain/npc-social-state.mjs';
import {benchmarkIntegrated,benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {world} from '../web/world.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(s,command,code)=>{const r=executeMinuteCommand(s,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};
const game=(options={})=>createMinuteGame({profile:'learning',walking:true,population:true,...options});
const expand=s=>run(s,{type:'neighborhood.enable'}).state;
const generate=s=>run(s,{type:'neighborhood.generate'}).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
function moveNpc(s,id,place,slot='rest'){
 const n=s.population.actors[id];n.place=place;n.mobility.position={node:place};n.week=weekOf(slot);
}
test('versioned procedural identities have unique existing dwellings, real occupations and deterministic valid routines',()=>{
 const ids=['m','f','n1','n2',...generatedIds],people=ids.map(npcIdentity);
 assert.equal(people.length,10);assert.equal(new Set(people.map(n=>n.name)).size,10);
 assert.equal(new Set(people.map(n=>n.home)).size,10);
 assert.equal(npcIdentity('g1-7'),null);assert.equal(npcIdentity('g2-16'),null);
 for(const id of generatedIds){
  const n=npcIdentity(id);assert.ok(world.building.units.some(u=>u.id===n.home));
  assert.equal(Object.isFrozen(n),true);assert.ok(n.age>=18);assert.ok(n.appearance);assert.ok(n.interest);
  assert.deepEqual(npcWeek(id),npcWeek(id));
  assert.ok(npcWeek(id)[0].includes(n.job==='Estudiante'?'study':'work'));
  assert.ok(npcWeek(id)[0].includes('sleep'));
 }
});
test('explicit generated cohort activation preserves legacy state and never invents elapsed history',()=>{
 const s=game({minute:617});
 reject(s,{type:'neighborhood.generate'},'NEIGHBORHOOD_REQUIRED');
 reject(createMinuteGame({walking:true}),{type:'neighborhood.generate'},'RELATIONSHIPS_REQUIRED');
 const old=expand(s),before=structuredClone(old);
 assert.equal(old.population.version,1);assert.deepEqual(reload(old),old);
 const r=run(old,{type:'neighborhood.generate'}),next=r.state;
 assert.equal(r.elapsed,0);assert.deepEqual(r.npcReports,{});
 assert.equal(next.population.version,2);assert.equal(next.population.generatedSince,617);
 assert.deepEqual(activePopulationIds(next.population),['m','f','n1','n2',...generatedIds]);
 assert.ok(generatedNeighborhoodEnabled(next.population));
 assert.deepEqual(next.relationships,old.relationships);
 for(const id of activePopulationIds(old.population))assert.deepEqual(next.population.actors[id],old.population.actors[id]);
 for(const id of generatedIds){
  const n=npcActor(next,id);assert.equal(n.timeline.minute,617);assert.equal(n.timeline.activity,null);
  assert.equal(n.place,'home');assert.equal(npcActivationMinute(next.population,id),617);
  assert.deepEqual(n.week,npcWeek(id));assert.equal(playerKnowledge(next,id),null);
 }
 assert.equal(next.moneyCents,old.moneyCents);assert.equal(next.encounters,undefined);
 assert.deepEqual(next,generate(old));assert.deepEqual(next,reload(next));assert.deepEqual(old,before);
 reject(next,{type:'neighborhood.generate'},'GENERATED_NEIGHBORHOOD_ALREADY_ENABLED');
});
test('generated cohort rejects partial membership, forged version, future activation and pre-activation activity',()=>{
 const s=generate(expand(game({minute:617})));
 for(const edit of [
  x=>delete x.population.actors['g1-1'],
  x=>x.population.actors['g1-7']=structuredClone(x.population.actors['g1-1']),
  x=>x.population.version=1,
  x=>x.population.generatedSince=618,
  x=>x.population.generatedSince=616,
  x=>x.population.actors['g1-1'].activity={id:'rest',start:616,end:627,practicePercent:0}
 ]){
  const x=structuredClone(s);edit(x);assert.throws(()=>reload(x));
 }
});
test('generated strangers retain private homes and reveal their identity only through real contact',()=>{
 let s=generate(expand(game({minute:1200,week:weekOf('rest')})));
 assert.deepEqual(localNpcContacts(s).map(n=>n.id),['m']);
 reject(s,{type:'encounter.start',npcId:'g1-1',duration:5},'NPC_NOT_NEARBY');
 // Public co-location fixture; no teleportation command or fabricated history.
 s.place='park';s.mobility.position={node:'park'};
 moveNpc(s,'g1-1','park');
 const observed=localNpcContacts(s).find(n=>n.id==='g1-1');
 assert.equal(observed.name,npcIdentity('g1-1').appearance);assert.equal(playerKnowledge(s,'g1-1'),null);
 const active=run(s,{type:'encounter.start',npcId:'g1-1',duration:5}).state;
 assert.equal(playerKnowledge(active,'g1-1'),null);
 const end=run(reload(active),{type:'advance',minutes:5}).state;
 assert.deepEqual(playerKnowledge(end,'g1-1'),{id:'g1-1',name:npcIdentity('g1-1').name});
 assert.equal(end.encounters.history['g1-1'].minutes,5);
 assert.equal(Object.keys(end.relationships.edges).length,6);
 assert.deepEqual(reload(end),end);
 const forged=structuredClone(end);forged.population.generatedSince=end.timeline.minute;
 assert.throws(()=>reload(forged));
});
test('generated NPCs independently form a real remote pair and preserve their relationship on reload',()=>{
 let s=generate(expand(game({minute:1200,place:'work',week:weekOf('work')})));
 for(const id of ['m','f','n1','n2',...generatedIds])moveNpc(s,id,'home','rest');
 moveNpc(s,'g1-1','park','social');moveNpc(s,'g1-2','park','rest');
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const first=auto(s,15);
 const pair=npcSocialSessions(first.state.npcSocial).find(a=>a.participants.includes('g1-1'));
 assert.ok(pair);assert.deepEqual(pair.participants,['g1-1','g1-2']);
 assert.equal(pair.start,1215);assert.equal(pair.place,'park');
 assert.equal(playerKnowledge(first.state,'g1-1'),null);
 assert.deepEqual(localNpcContacts(first.state),[]);
 const end=auto(reload(first.state),pair.end-pair.start);
 const h=npcSocialHistories(end.state.npcSocial).find(h=>h.participants.includes('g1-1'));
 assert.ok(h);assert.equal(h.minutes,pair.end-pair.start);
 assert.equal(end.npcReports['g1-1'].activityMinutes.conversation,h.minutes);
 assert.equal(Object.keys(end.state.relationships.edges).length,6);
 assert.deepEqual(reload(end.state),end.state);
 const forged=structuredClone(end.state);forged.population.generatedSince=end.state.timeline.minute;
 assert.throws(()=>reload(forged));
});
test('integrated ten-NPC day is deterministic across chunking and benchmark measures eleven actual actors',()=>{
 const s=benchmarkWorld({npcs:10,social:true});
 const full=auto(s,1440);
 let current=s;
 for(let i=0;i<24;i++)current=reload(auto(current,60).state);
 assert.deepEqual(current,full.state);
 assert.equal(Object.keys(full.npcReports).length,10);
 for(const id of activePopulationIds(s.population)){
  const p=full.npcReports[id];assert.equal(p.elapsed,1440);
  assert.equal(Object.values(p.activityMinutes).reduce((a,b)=>a+b,0),1440);
  assert.equal(npcActor(full.state,id).timeline.minute,1440);
 }
 const b=benchmarkIntegrated({npcs:10,social:true,minutes:120,repeats:1,componentIterations:2});
 assert.equal(b.actors,11);assert.equal(b.actorMinutes,1320);assert.match(b.fingerprint,/^[0-9a-f]{64}$/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,districtPopulationEnabled,npcActor,npcWeek,npcActivationMinute} from '../web/application/minute-population.mjs';
import {districtResidentIds,npcIdentity,playerKnowledge} from '../web/domain/npc-identities.mjs';
import {actorHomePlace,validateDistrictRoster,residentSiteOptions} from '../web/domain/district.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcSocialSessions,npcSocialHistories} from '../web/domain/npc-social-state.mjs';
import {benchmarkWorld,benchmarkIntegrated} from '../scripts/benchmark-minute.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(s,command,code)=>{const r=executeMinuteCommand(s,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};
const game=(options={})=>createMinuteGame({profile:'learning',walking:true,population:true,week:weekOf('rest'),...options});
const ten=s=>run(run(s,{type:'neighborhood.enable'}).state,{type:'neighborhood.generate'}).state;
const expand=s=>run(s,{type:'neighborhood.expandDistrict'}).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
function moveNpc(s,id,place,slot='rest'){
 const n=s.population.actors[id];n.place=place;n.mobility.position={node:place};n.week=weekOf(slot);
}
test('second generated cohort is stable and has feasible housing, workplaces and study assignments',()=>{
 const s=expand(ten(game())),ids=activePopulationIds(s.population);
 assert.equal(ids.length,25);assert.equal(districtResidentIds.length,15);
 assert.equal(new Set(ids).size,25);assert.equal(new Set(ids.map(id=>npcIdentity(id).name)).size,25);
 const roster=validateDistrictRoster(['p',...ids].map(npcIdentity));
 assert.deepEqual(roster,{residents:26,occupiedUnits:25,residential:{home:16,home2:10},workplaces:{work:8,work2:5},students:13});
 for(const id of districtResidentIds){
  const n=npcIdentity(id),a=npcActor(s,id),sites=residentSiteOptions(n);
  assert.ok(Object.isFrozen(n));assert.equal(a.residenceUnit,sites.residenceUnit);
  assert.equal(a.workplace,sites.workplace);assert.equal(a.place,actorHomePlace(a));
  assert.deepEqual(a.week,npcWeek(id));assert.ok(a.week[0].includes(n.job==='Estudiante'?'study':'work'));
  assert.equal(playerKnowledge(s,id),null);
 }
 assert.equal(npcIdentity('g2-16'),null);assert.equal(npcIdentity('g3-26'),null);
});
test('district activation is explicit, does not alter previous actors and has a distinct activation floor',()=>{
 reject(game(),{type:'neighborhood.expandDistrict'},'GENERATED_NEIGHBORHOOD_REQUIRED');
 let old=ten(game({minute:600}));
 old=auto(old,60).state;
 assert.equal(old.timeline.activity,null);
 assert.equal(old.population.version,2);assert.deepEqual(reload(old),old);
 const snapshot=structuredClone(old);
 const r=run(old,{type:'neighborhood.expandDistrict'}),s=r.state;
 assert.equal(s.timeline.minute,660);assert.equal(r.elapsed,0);assert.deepEqual(r.npcReports,{});
 assert.equal(s.population.version,3);assert.equal(s.population.generatedSince,600);assert.equal(s.population.districtSince,660);
 assert.equal(districtPopulationEnabled(s.population),true);
 assert.deepEqual(s.relationships,old.relationships);assert.equal(s.moneyCents,old.moneyCents);
 for(const id of activePopulationIds(old.population))assert.deepEqual(s.population.actors[id],old.population.actors[id]);
 for(const id of districtResidentIds){
  const a=npcActor(s,id);assert.equal(a.timeline.minute,660);assert.equal(a.timeline.activity,null);assert.equal(npcActivationMinute(s.population,id),660);
 }
 assert.deepEqual(reload(s),s);assert.deepEqual(expand(old),s);assert.deepEqual(old,snapshot);
 reject(s,{type:'neighborhood.expandDistrict'},'DISTRICT_POPULATION_ALREADY_ENABLED');
});
test('district saves reject missing cohort members, mismatched sites and history before activation',()=>{
 const s=expand(ten(game({minute:617})));
 for(const edit of [
  x=>delete x.population.actors['g2-1'],
  x=>delete x.population.actors['g1-1'],
  x=>x.population.actors['g2-16']=structuredClone(x.population.actors['g2-1']),
  x=>x.population.version=2,
  x=>x.population.districtSince=618,
  x=>x.population.districtSince=616,
  x=>x.population.actors['g2-7'].residenceUnit='b02-20',
  x=>x.population.actors['g2-7'].workplace='work',
  x=>x.population.actors['g2-1'].activity={id:'rest',start:616,end:627,practicePercent:0}
 ]){
  const x=structuredClone(s);edit(x);assert.throws(()=>reload(x));
 }
});
test('new worker travels from block two to the assigned workplace before earning wages and returns to sleep',()=>{
 let s=expand(ten(game({minute:540})));
 const id='g2-7',n=s.population.actors[id],balance=BigInt(n.moneyCents);
 n.week=weekOf('work');
 assert.equal(n.place,'home2');assert.equal(n.workplace,'work2');
 const arrived=auto(s,10);
 assert.equal(npcActor(arrived.state,id).place,'work2');assert.equal(arrived.npcReports[id].paid,0);
 assert.equal(arrived.npcReports[id].walkedMeters,800);
 const worked=auto(reload(arrived.state),50);
 assert.equal(worked.npcReports[id].paid,50);assert.equal(npcActor(worked.state,id).moneyCents,String(balance+750n));
 worked.state.population.actors[id].week=weekOf('sleep');
 const slept=auto(reload(worked.state),60);
 assert.equal(npcActor(slept.state,id).place,'home2');assert.equal(slept.npcReports[id].activityMinutes.sleep,50);
 assert.equal(slept.npcReports[id].walkedMeters,800);assert.equal(slept.npcReports[id].paid,0);
});
test('residential privacy remains per dwelling and new resident identity requires actual player conversation',()=>{
 let s=expand(ten(game({minute:1200,place:'home2'})));
 assert.deepEqual(localNpcContacts(s),[]);
 reject(s,{type:'encounter.start',npcId:'g2-7',duration:5},'NPC_NOT_NEARBY');
 // Controlled public co-location fixture, no synthetic relationship.
 s.place='park';s.mobility.position={node:'park'};
 moveNpc(s,'g2-7','park');
 const seen=localNpcContacts(s).find(n=>n.id==='g2-7');
 assert.equal(seen.name,npcIdentity('g2-7').appearance);
 assert.equal(playerKnowledge(s,'g2-7'),null);
 const active=run(s,{type:'encounter.start',npcId:'g2-7',duration:5}).state;
 const done=run(reload(active),{type:'advance',minutes:5}).state;
 assert.deepEqual(playerKnowledge(done,'g2-7'),{id:'g2-7',name:npcIdentity('g2-7').name});
 assert.equal(done.encounters.history['g2-7'].minutes,5);
 assert.equal(Object.keys(done.relationships.edges).length,6);
 assert.deepEqual(reload(done),done);
 const forged=structuredClone(done);forged.population.districtSince=1201;
 assert.throws(()=>reload(forged));
});
test('autonomous encounter across cohorts preserves sparse relationship and activation constraints',()=>{
 let p=expand(ten(game({minute:1200,place:'work'})));
 for(const id of activePopulationIds(p.population))moveNpc(p,id,actorHomePlace(npcActor(p,id)));
 moveNpc(p,'g1-1','park','social');moveNpc(p,'g2-7','park','rest');
 p=run(p,{type:'npcSocial.configure',enabled:true}).state;
 const r=auto(p,15),pair=npcSocialSessions(r.state.npcSocial).find(a=>a.participants.includes('g2-7'));
 assert.ok(pair);assert.deepEqual(pair.participants,['g1-1','g2-7']);
 const end=auto(reload(r.state),pair.end-pair.start);
 const h=npcSocialHistories(end.state.npcSocial).find(h=>h.participants.includes('g2-7'));
 assert.ok(h);assert.equal(h.minutes,pair.end-pair.start);
 assert.equal(end.npcReports['g2-7'].activityMinutes.conversation,h.minutes);
 assert.equal(Object.keys(end.state.relationships.edges).length,6);
 assert.equal(playerKnowledge(end.state,'g2-7'),null);
 assert.deepEqual(reload(end.state),end.state);
 const forged=structuredClone(end.state);forged.population.districtSince=pair.start+1;
 assert.throws(()=>reload(forged));
});
test('integrated 25-NPC day preserves all actor clocks and exact state across hourly reloads',()=>{
 const s=benchmarkWorld({npcs:25,social:true});
 const full=auto(s,1440);
 let current=s;
 for(let i=0;i<24;i++)current=reload(auto(current,60).state);
 assert.deepEqual(current,full.state);
 assert.equal(Object.keys(full.npcReports).length,25);
 for(const id of activePopulationIds(s.population)){
  const p=full.npcReports[id],a=npcActor(full.state,id);
  assert.equal(p.elapsed,1440);assert.equal(a.timeline.minute,1440);
  assert.equal(Object.values(p.activityMinutes).reduce((a,b)=>a+b,0),1440);
  assert.equal(p.receipts.reduce((n,r)=>n+BigInt(r.deltaCents),0n),BigInt(a.moneyCents)-BigInt(npcActor(s,id).moneyCents));
 }
 const b=benchmarkIntegrated({npcs:25,social:true,minutes:120,repeats:1,componentIterations:2});
 assert.equal(b.actors,26);assert.equal(b.actorMinutes,3120);assert.match(b.fingerprint,/^[0-9a-f]{64}$/);
});

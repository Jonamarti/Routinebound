import test from 'node:test';
import assert from 'node:assert/strict';
import {matchLocalNpcCandidates,localMatchingRules} from '../web/domain/local-npc-matching.mjs';
import {npcPairKey,npcSocialSessions,npcSocialHistories,upgradeNpcSocial} from '../web/domain/npc-social-state.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {npcActor} from '../web/application/minute-population.mjs';
import {proposeNpcEncounters,npcSocialRules} from '../web/application/npc-social.mjs';
import {relationshipKey} from '../web/domain/relationships.mjs';
import {clockParts} from '../web/domain/clock.mjs';
const ids=['m','f','n1','n2'],weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const configure=(s,enabled=true)=>run(s,{type:'npcSocial.configure',enabled}).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const sessions=s=>npcSocialSessions(s.npcSocial),histories=s=>npcSocialHistories(s.npcSocial);
function base({expanded=true,...options}={}){
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'work',minute:1200,week:weekOf('rest'),...options});
 if(expanded)s=run(s,{type:'neighborhood.enable'}).state;
 for(const id of expanded?ids:ids.slice(0,2)){
  const n=s.population.actors[id];n.place='park';n.mobility.position={node:'park'};n.week=weekOf('social');n.activity=null;
 }
 return s;
}
function candidate(id,order,location='park',social=true,availableMinutes=15){
 return {id,order,location,place:location.startsWith('home:')?'home':location,social,availableMinutes};
}
function assertDisjoint(pairs){
 const all=pairs.flatMap(s=>s.participants);
 assert.equal(new Set(all).size,all.length);
}
test('local matcher forms disjoint pairs, requires social intent, and never crosses place or apartment groups',()=>{
 const c=[candidate('a',0,'park'),candidate('b',1,'park',false,7),
  candidate('c',2,'gym'),candidate('d',3,'gym'),candidate('e',4,'home:A'),candidate('f',5,'home:B'),
  candidate('g',6,'school',false),candidate('h',7,'school',false),candidate('i',8,'work',true,4)];
 const r=matchLocalNpcCandidates(c,{minute:1215});
 assertDisjoint(r.sessions);assert.equal(r.sessions.length,2);
 assert.deepEqual(r.sessions.find(s=>s.place==='park'),{participants:['a','b'],start:1215,end:1220,place:'park'});
 assert.deepEqual(r.sessions.find(s=>s.place==='gym'),{participants:['c','d'],start:1215,end:1225,place:'gym'});
 assert.deepEqual(matchLocalNpcCandidates([...c].reverse(),{minute:1215}),r);
});
test('bounded matching respects per-pair and actor cooldown, and does not strand a rejected partner',()=>{
 const c=Array.from({length:6},(_,i)=>candidate('a'+i,i));
 const minute=1200,h=new Map([[npcPairKey('a0','a1'),{lastMinute:1190}],[npcPairKey('a0','a2'),{lastMinute:1190}]]);
 const r=matchLocalNpcCandidates(c,{minute,histories:h,lastContacts:new Map([['a5',1180]])});
 assertDisjoint(r.sessions);
 for(const s of r.sessions){
  assert.ok(!s.participants.includes('a5'));
  assert.ok(!h.has(npcPairKey(...s.participants)));
 }
 assert.ok(r.sessions.length>0);
 assert.ok(r.candidateChecks<=2*localMatchingRules.partnerChecks*c.length);
 const fresh=matchLocalNpcCandidates(c,{minute:2640,histories:h});
 assert.equal(fresh.sessions.length,3);
});
test('bounded candidate checks on 10,000 synthetic candidates dispersed and concentrated, without all-pairs enumeration',t=>{
 const count=10000;
 const c=Array.from({length:count},(_,i)=>candidate('person-'+i,i,'area-'+Math.floor(i/100)));
 const dispersed=matchLocalNpcCandidates(c,{minute:1200});
 const crowded=matchLocalNpcCandidates(c.map(x=>({...x,location:'park',place:'park'})),{minute:1200});
 for(const r of [dispersed,crowded]){
  assert.equal(r.eligible,count);assert.equal(r.sessions.length,count/2);assertDisjoint(r.sessions);
  assert.ok(r.candidateChecks<=count*localMatchingRules.partnerChecks*2);
  assert.equal(r.candidateChecks,count/2);
 }
 const small=c.slice(0,100).map(x=>({...x,location:'park',place:'park'}));
 const blocked=new Map();
 // Adversarial fixture: every possible pair inside this small group is cooling down.
 for(let i=0;i<small.length;i++)for(let j=i+1;j<small.length;j++)blocked.set(npcPairKey(small[i].id,small[j].id),{lastMinute:1199});
 const denied=matchLocalNpcCandidates(small,{minute:1200,histories:blocked});
 assert.equal(denied.sessions.length,0);assert.ok(denied.candidateChecks<=small.length*2*localMatchingRules.partnerChecks);
 t.diagnostic(JSON.stringify({candidates:count,dispersedGroups:dispersed.groups,dispersedChecks:dispersed.candidateChecks,crowdedChecks:crowded.candidateChecks,formedPairs:crowded.sessions.length,allPossiblePairs:count*(count-1)/2,blockedGroupChecks:denied.candidateChecks}));
});
test('four available residents reserve two conversations and independently create sparse bonds, not all possible bonds',()=>{
 const s=configure(base()),r=auto(s,15);
 assert.equal(r.state.timeline.minute,1215);assert.equal(r.state.npcSocial.version,2);
 assert.equal(sessions(r.state).length,2);assertDisjoint(sessions(r.state));
 assert.equal(Object.keys(r.state.relationships.edges).length,4);
 for(const id of ids)assert.equal(npcActor(r.state,id).timeline.activity.id,'conversation');
 const end=auto(loadMinuteGame(JSON.stringify(r.state)),10);
 assert.equal(end.state.timeline.minute,1225);assert.equal(sessions(end.state).length,0);
 assert.equal(histories(end.state).length,2);assert.equal(end.npcEncountersCompleted.length,2);
 for(const h of histories(end.state)){
  assert.equal(h.sessions,1);assert.equal(h.minutes,10);assert.equal(h.firstMinute,1215);assert.equal(h.lastMinute,1225);
  for(const [a,b] of [h.participants,[...h.participants].reverse()]){
   const edge=end.state.relationships.edges[relationshipKey(a,b)];
   assert.equal(edge.kind,'acquaintance');assert.equal(edge.anchorMinute,1225);assert.ok(edge.closeness>500);
  }
 }
 assert.equal(Object.keys(end.state.relationships.edges).length,8);
 for(const id of ids)assert.equal(end.npcReports[id].activityMinutes.conversation,10);
 assert.equal(end.state.encounters,undefined);assert.equal(end.state.moneyCents,s.moneyCents);
});
test('different public places form independent conversations and unavailable actors cannot be used',()=>{
 const s=base();
 for(const id of ['m','n1']){const n=s.population.actors[id];n.place='gym';n.mobility.position={node:'gym'};n.week=weekOf('rest');}
 // At least one person has social intent but that slot normally takes
 // them to the park. Use public park pair and separate home pair denial.
 const r=auto(configure(s),15);
 assert.equal(sessions(r.state).length,1);assert.deepEqual(sessions(r.state)[0].participants,['f','n2']);
 assert.equal(npcActor(r.state,'m').place,'gym');assert.equal(npcActor(r.state,'n1').place,'gym');
 const homes=base({place:'home'});
 for(const id of ids){const n=homes.population.actors[id];n.place='home';n.mobility.position={node:'home'};n.week=weekOf('rest');}
 assert.equal(sessions(auto(configure(homes),15).state).length,0);
});
test('an in-progress player conversation excludes only its own participant, leaving a separate NPC pair eligible',()=>{
 const s=configure(base({place:'park',minute:1200}));
 const waiting=auto(s,5).state;
 const talk=run(waiting,{type:'encounter.start',npcId:'n1',duration:15}).state;
 const r=auto(talk,10);
 assert.equal(r.state.timeline.minute,1215);assert.equal(r.state.encounters.active.npcId,'n1');
 assert.equal(sessions(r.state).length,1);
 assert.ok(!sessions(r.state)[0].participants.includes('n1'));
 const end=auto(r.state,10);
 assert.equal(end.state.encounters.history.n1.minutes,15);
 assert.equal(end.npcEncountersCompleted.length,1);
 assert.equal(histories(end.state)[0].minutes,10);
});
test('same-clock pair completions, chunked advances, and independent player wages remain exact',()=>{
 const s=configure(start(base({week:weekOf('work')}),'work',{duration:60}));
 const whole=advance(s,60);
 let current=s,completed=[],paid=0,receipts=[],talk=Object.fromEntries(ids.map(id=>[id,0]));
 for(let i=0;i<60;i++){
  const r=advance(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  completed.push(...(r.npcEncountersCompleted??[]));paid+=r.paid;receipts.push(...r.receipts);
  for(const id of ids)talk[id]+=r.npcReports[id].activityMinutes.conversation??0;
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(completed,whole.npcEncountersCompleted);
 assert.equal(paid,60);assert.equal(whole.paid,60);assert.deepEqual(receipts,whole.receipts);
 assert.deepEqual(talk,{m:10,f:10,n1:10,n2:10});assert.equal(current.moneyCents,'45900');
});
test('expansion upgrades a legacy active reservation and prior history without changing elapsed time or scores',()=>{
 let s=configure(base({expanded:false}));
 s=auto(s,15).state;
 assert.equal(s.npcSocial.version,1);const active=s.npcSocial.active;
 const idle=run(s,{type:'activity.cancel'}).state;
 const upgraded=run(idle,{type:'neighborhood.enable'}).state;
 assert.equal(upgraded.npcSocial.version,2);assert.deepEqual(sessions(upgraded),[active]);
 assert.deepEqual(upgraded.relationships,idle.relationships);assert.equal(upgraded.timeline.minute,idle.timeline.minute);
 assert.equal(upgraded.population.neighborhoodSince,1215);
 const done=auto(upgraded,10).state;
 assert.equal(histories(done)[0].minutes,10);assert.equal(histories(done)[0].firstMinute,1215);
 assert.equal(Object.keys(done.relationships.edges).length,6);
 const legacyDone=auto(s,10).state,legacyIdle=run(legacyDone,{type:'activity.cancel'}).state;
 const oldHistory=legacyDone.npcSocial.history;
 const expanded=run(legacyIdle,{type:'neighborhood.enable'}).state;
 assert.deepEqual(histories(expanded),[{participants:['m','f'],...oldHistory}]);
 assert.deepEqual(expanded.relationships,legacyDone.relationships);
 assert.deepEqual(upgradeNpcSocial(upgradeNpcSocial(s.npcSocial)),upgradeNpcSocial(s.npcSocial));
});
test('an old expanded save with v1 policy can be loaded and upgraded explicitly without losing prior pair history',()=>{
 const s=base();
 const old={...s,npcSocial:{version:1,startedAt:1200,active:null,history:null,enabled:true}};
 assert.deepEqual(loadMinuteGame(JSON.stringify(old)),old);
 const newer=configure(old);
 assert.equal(newer.npcSocial.version,2);assert.deepEqual(sessions(newer),[]);assert.deepEqual(histories(newer),[]);
 assert.deepEqual(newer.relationships,old.relationships);
 assert.equal(sessions(auto(old,15).state).length,2);
});
test('forged duplicate actor reservation, incorrect history key, unrecorded relationship and invalid dates cannot load',()=>{
 const s=auto(configure(base()),15).state;
 const [a,b]=sessions(s),ka=npcPairKey(...a.participants),kb=npcPairKey(...b.participants);
 for(const mutate of [
  x=>x.npcSocial.active[kb].participants[0]=a.participants[0],
  x=>x.npcSocial.active.fake=structuredClone(x.npcSocial.active[ka]),
  x=>x.npcSocial.active[ka].start=1199,
  x=>x.npcSocial.active[ka].place='home',
  x=>delete x.npcSocial.active[ka]
 ]){
  const copy=structuredClone(s);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 const done=auto(s,10).state;
 for(const mutate of [
  x=>x.npcSocial.history[ka].lastMinute++,
  x=>x.npcSocial.history[ka].firstMinute=1190,
  x=>delete x.npcSocial.history[ka],
  x=>x.npcSocial.history.fake=structuredClone(x.npcSocial.history[ka]),
  x=>delete x.relationships.edges[relationshipKey(...a.participants)]
 ]){
  const copy=structuredClone(done);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
});
test('natural weekly simulation of all four NPCs retains original player pay and sparse actual pair histories',t=>{
 const initial=createMinuteGame({profile:'learning',walking:true,population:true,food:true});
 const expanded=run(initial,{type:'neighborhood.enable'}).state,baseline=auto(expanded,10080),s=configure(expanded),whole=auto(s,10080);
 let current=s,completed=[],paid=0,receipts=[];
 for(let i=0;i<7;i++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));completed.push(...(r.npcEncountersCompleted??[]));paid+=r.paid;receipts.push(...r.receipts);
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(completed,whole.npcEncountersCompleted);
 assert.equal(paid,1800);assert.deepEqual(receipts,baseline.receipts);
 assert.equal(whole.npcReports.m.paid,2400);assert.equal(whole.npcReports.n1.paid,2400);
 assert.equal(whole.npcReports.f.activityMinutes.study,1200);assert.equal(whole.npcReports.n2.activityMinutes.study,1200);
 assert.ok(histories(current).length>1);
 assert.equal(Object.keys(current.relationships.edges).length,4+histories(current).length*2);
 const last=new Map(),pairLast=new Map();
 for(const event of completed){
  const key=npcPairKey(...event.participants);assert.ok(event.start-(pairLast.get(key)??-Infinity)>=npcSocialRules.cooldown);pairLast.set(key,event.end);
  for(const id of event.participants){assert.ok(event.start-(last.get(id)??-Infinity)>=npcSocialRules.actorCooldown);last.set(id,event.end);}
 }
 const actorMinutes=ids.reduce((n,id)=>n+(whole.npcReports[id].activityMinutes.conversation??0),0);
 assert.equal(actorMinutes,completed.reduce((n,e)=>n+2*e.minutes,0));
 t.diagnostic(JSON.stringify({actors:4,meetings:completed.length,pairs:histories(current).length,sharedMinutes:actorMinutes/2,playerPaid:paid,elenaPaid:whole.npcReports.m.paid,ikerPaid:whole.npcReports.n1.paid,saraStudy:whole.npcReports.f.activityMinutes.study,noraStudy:whole.npcReports.n2.activityMinutes.study,edges:Object.keys(current.relationships.edges).length,balance:current.moneyCents}));
});

test('shorter and longer disjoint meetings close in chronological order across a larger advance',()=>{
 const s=base({minute:1170});
 const next=clockParts(1200);
 s.population.actors.f.week[next.dayIndex][next.hour]='study';
 const initial=auto(configure(s),15).state;
 const reservations=sessions(initial);
 assert.equal(reservations.length,2);
 assert.deepEqual(reservations.map(a=>a.end-a.start).sort((a,b)=>a-b),[5,10]);
 const whole=auto(initial,10),part=auto(initial,5),end=auto(loadMinuteGame(JSON.stringify(part.state)),5);
 assert.equal(sessions(part.state).length,1);assert.equal(histories(part.state).length,1);
 assert.deepEqual(whole.state,end.state);
 assert.deepEqual(whole.npcEncountersCompleted,[...part.npcEncountersCompleted,...end.npcEncountersCompleted]);
 assert.deepEqual(whole.npcEncountersCompleted.map(a=>a.end),[1190,1195]);
});

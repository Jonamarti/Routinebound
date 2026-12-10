import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {npcActor} from '../web/application/minute-population.mjs';
import {proposeNpcEncounter,npcSocialRules} from '../web/application/npc-social.mjs';
import {relationshipKey,relationshipView} from '../web/domain/relationships.mjs';
import {clockParts} from '../web/domain/clock.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const configure=(s,enabled=true)=>run(s,{type:'npcSocial.configure',enabled}).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const active=s=>s.npcSocial?.active;
const pair=['m','f'];
function game(options={}){
 const s=createMinuteGame({profile:'learning',walking:true,population:true,place:'work',minute:540,week:weekOf('work'),...options});
 for(const id of pair){
  const n=s.population.actors[id];n.place='park';n.mobility.position={node:'park'};n.week=weekOf('social');
 }
 return s;
}
const meeting=()=>advance(configure(start(game(),'work',{duration:480})),15).state;
const edge=(s,from,to)=>s.relationships.edges[relationshipKey(from,to)];
test('NPC meetings are an explicit option and do not invent initial acquaintances or elapsed history',()=>{
 const s=game(),before=structuredClone(s);
 assert.equal(s.npcSocial,undefined);assert.equal(Object.keys(s.relationships.edges).length,4);
 assert.equal(auto(s,60).state.npcSocial,undefined);
 const configured=configure(s);
 assert.deepEqual(configured.npcSocial,{version:1,startedAt:540,active:null,history:null,enabled:true});
 assert.equal(configured.timeline.minute,s.timeline.minute);assert.deepEqual(configured.population,s.population);
 assert.deepEqual(configured.relationships,s.relationships);assert.deepEqual(s,before);
 assert.equal(relationshipView(configured.relationships,'m','f',540),null);
 assert.deepEqual(loadMinuteGame(JSON.stringify(configured)),configured);
 reject(createMinuteGame({walking:true}),{type:'npcSocial.configure',enabled:true},'RELATIONSHIPS_REQUIRED');
 reject(s,{type:'npcSocial.configure',enabled:'yes'},'INVALID_NPC_SOCIAL');
});
test('a remote NPC pair reserves their own physical encounter at the exact boundary without pausing Alex',()=>{
 const s=configure(start(game(),'work',{duration:480})),r=advance(s,15);
 assert.equal(r.code,'OK');assert.equal(r.elapsed,15);assert.equal(r.paid,15);
 assert.equal(r.state.timeline.minute,555);assert.equal(r.state.timeline.activity.id,'work');
 assert.equal(r.state.timeline.activity.end,1020);
 assert.deepEqual(active(r.state),{participants:pair,start:555,end:565,place:'park'});
 assert.equal(r.state.npcSocial.history,null);assert.deepEqual(r.state.relationships,s.relationships);
 assert.equal(r.state.encounters,undefined);assert.equal(r.state.initiative,undefined);
 for(const id of pair){
  const n=npcActor(r.state,id);
  assert.equal(n.timeline.activity.id,'conversation');assert.equal(n.timeline.activity.start,555);
  assert.equal(n.timeline.activity.end,565);assert.equal(n.place,'park');
  assert.equal(r.npcReports[id].elapsed,15);assert.equal(r.npcReports[id].activityMinutes.conversation,undefined);
 }
 assert.equal(r.state.moneyCents,'45225');
});
test('first completed contact creates exactly two sparse directional edges and actual shared history',()=>{
 const s=meeting(),partial=advance(s,4);
 assert.equal(partial.elapsed,4);assert.deepEqual(partial.state.relationships,s.relationships);
 assert.equal(partial.state.npcSocial.history,null);
 for(const id of pair)assert.equal(partial.npcReports[id].activityMinutes.conversation,4);
 const r=advance(loadMinuteGame(JSON.stringify(partial.state)),6);
 assert.equal(r.state.timeline.minute,565);assert.equal(active(r.state),null);
 assert.deepEqual(r.state.npcSocial.history,{sessions:1,minutes:10,firstMinute:555,lastMinute:565});
 assert.deepEqual(r.npcEncountersCompleted,[{participants:pair,start:555,end:565,place:'park',minutes:10}]);
 assert.equal(Object.keys(r.state.relationships.edges).length,6);
 assert.equal(edge(r.state,'m','f').kind,'acquaintance');assert.equal(edge(r.state,'m','f').closeness,660);
 assert.equal(edge(r.state,'f','m').closeness,620);assert.equal(edge(r.state,'m','f').trust,80);
 assert.equal(edge(r.state,'f','m').trust,40);
 for(const [key,value] of Object.entries(s.relationships.edges))assert.deepEqual(r.state.relationships.edges[key],value);
 assert.equal(r.state.encounters,undefined);assert.equal(r.state.moneyCents,'45375');
 for(const id of pair){
  assert.equal(r.npcReports[id].activityMinutes.conversation,6);
  assert.equal(npcActor(r.state,id).timeline.activity,null);
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(r.state)),r.state);
});
test('eight-hour player shift and wallet are unchanged by independent NPC meetings',t=>{
 const s=start(game(),'work',{duration:480}),baseline=advance(s,480),r=advance(configure(s),480);
 assert.equal(r.elapsed,480);assert.equal(r.paid,480);assert.equal(r.practice,480);
 assert.deepEqual(r.activityMinutes,{work:480});assert.deepEqual(r.receipts,baseline.receipts);
 assert.equal(r.state.moneyCents,'52200');assert.deepEqual(r.state.needs,baseline.state.needs);
 assert.deepEqual(r.state.skills,baseline.state.skills);assert.deepEqual(r.state.timeline,baseline.state.timeline);
 assert.equal(r.npcEncountersCompleted.length,1);assert.equal(r.state.npcSocial.history.minutes,10);
 for(const id of pair){
  assert.equal(r.npcReports[id].elapsed,480);assert.equal(r.npcReports[id].activityMinutes.conversation,10);
  assert.equal(r.npcReports[id].paid,0);assert.equal(npcActor(r.state,id).moneyCents,npcActor(baseline.state,id).moneyCents);
 }
 t.diagnostic(JSON.stringify({playerPaid:r.paid,wageCents:7200,meetings:r.npcEncountersCompleted.length,npcSharedMinutes:r.state.npcSocial.history.minutes}));
});
test('a shared building is not the same private dwelling, and a remote NPC is never moved to an encounter',()=>{
 const s=configure(game());
 const snapshot=structuredClone(s);snapshot.timeline.minute=555;
 for(const id of pair){const n=snapshot.population.actors[id];n.place='home';n.mobility.position={node:'home'};}
 assert.equal(proposeNpcEncounter(snapshot,minuteActivities,minuteDurations),null);
 const remote=game();const f=remote.population.actors.f;f.place='home';f.mobility.position={node:'home'};f.week=weekOf('rest');
 const r=auto(configure(remote),60);
 assert.equal(active(r.state),null);assert.equal(r.state.npcSocial.history,null);
 assert.equal(npcActor(r.state,'f').place,'home');assert.equal(Object.keys(r.state.relationships.edges).length,4);
});
test('autonomous meeting requires social intent, leisure availability and no urgent care for either actor',()=>{
 const noIntent=game();for(const id of pair)noIntent.population.actors[id].week=weekOf('rest');
 assert.equal(auto(configure(noIntent),60).state.npcSocial.history,null);
 const busy=game();busy.population.actors.m.week=weekOf('work');busy.population.actors.m.place='work';busy.population.actors.m.mobility.position={node:'work'};
 const r=auto(configure(busy),60);
 assert.equal(r.state.npcSocial.history,null);assert.equal(r.npcReports.m.paid,60);
 const needy=auto(game(),1).state;
 needy.population.actors.m.needs.hydration=5*6000;
 const low=auto(configure(needy),14);
 assert.equal(active(low.state),null);assert.equal(low.state.npcSocial.history,null);
});
test('a short leisure window allows five minutes; reserved work departure prevents an encounter',()=>{
 const short=game({minute:1180});
 const next=clockParts(1200);
 short.population.actors.m.week[next.dayIndex][next.hour]='study';
 const r=auto(configure(short),5);
 assert.equal(active(r.state).start,1185);assert.equal(active(r.state).end,1190);
 const done=auto(r.state,5);
 assert.equal(done.state.npcSocial.history.minutes,5);
 const work=game({minute:1174});
 work.population.actors.m.week[next.dayIndex][next.hour]='work';
 const protectedRun=auto(configure(work),86);
 assert.equal(protectedRun.state.npcSocial.history,null);
 assert.equal(protectedRun.npcReports.m.paid,60);
 assert.equal(npcActor(protectedRun.state,'m').place,'work');
});
test('disabling new meetings and cancelling Alex primary do not interrupt a reserved NPC meeting',()=>{
 const s=meeting(),part=advance(s,3).state;
 const off=configure(part,false);
 assert.equal(off.npcSocial.enabled,false);assert.deepEqual(active(off),active(part));
 const stopped=run(off,{type:'activity.cancel'}).state;
 assert.equal(stopped.timeline.activity,null);assert.deepEqual(active(stopped),active(part));
 assert.equal(stopped.npcSocial.history,null);
 const r=auto(stopped,27);
 assert.equal(r.state.timeline.minute,585);
 assert.equal(r.state.npcSocial.history.minutes,10);assert.equal(r.npcEncountersCompleted.length,1);
 assert.equal(r.state.npcSocial.enabled,false);
 const later=auto(r.state,1440);
 assert.equal(later.state.npcSocial.history.sessions,1);
 assert.equal(configure(later.state).npcSocial.history.sessions,1);
});
test('NPCs already in a meeting cannot simultaneously talk to Alex',()=>{
 const s=game({place:'park',week:weekOf('rest')}),r=auto(configure(s),15);
 assert.ok(active(r.state));assert.equal(r.state.timeline.activity.id,'rest');
 reject(r.state,{type:'encounter.start',npcId:'m',duration:5},'NPC_BUSY');
 reject(r.state,{type:'encounter.start',npcId:'f',duration:5,mode:'secondary'},'NPC_BUSY');
 reject(r.state,{type:'encounter.cancel'},'NO_ENCOUNTER');
 const done=auto(r.state,10);
 const talk=run(done.state,{type:'encounter.start',npcId:'m',duration:5});
 assert.equal(talk.state.encounters.active.npcId,'m');
});
test('player-facing consent wins at a common boundary; refusal leaves a later independent meeting possible',()=>{
 const s=configure(game({place:'park',week:weekOf('rest')}));
 const consent=run(s,{type:'initiative.configure',enabled:true}).state;
 const first=auto(consent,60);
 assert.equal(first.code,'INVITATION_PENDING');assert.equal(first.elapsed,15);
 assert.equal(first.state.initiative.pending.npcId,'f');assert.equal(active(first.state),null);
 const refused=run(first.state,{type:'initiative.respond',accept:false}).state;
 const second=auto(refused,15);
 assert.equal(second.code,'OK');assert.equal(second.state.timeline.minute,570);
 assert.equal(second.state.initiative.pending,null);assert.equal(active(second.state).start,570);
 const finished=auto(second.state,10);
 assert.equal(finished.state.npcSocial.history.minutes,10);assert.equal(finished.state.encounters,undefined);
});
test('same pair has a full 24-hour cooldown after completion and develops its own bond on reunion',()=>{
 const s=meeting(),r=advance(s,10);
 const t=auto(r.state,1440);
 assert.equal(t.state.timeline.minute,2005);assert.equal(t.state.npcSocial.history.sessions,1);
 // Isolate the cooldown from fatigue accumulated in the synthetic
 // all-day-social fixture; put both actors in a valid rested snapshot.
 const rested=structuredClone(t.state),fresh=game();
 for(const id of pair){const n=rested.population.actors[id];n.needs=structuredClone(fresh.population.actors[id].needs);n.activity=null;}
 const next=auto(rested,5);
 assert.equal(next.state.timeline.minute,2010);assert.ok(active(next.state));
 assert.equal(active(next.state).start,2010);
 const done=auto(next.state,10);
 assert.equal(done.state.npcSocial.history.sessions,2);assert.equal(done.state.npcSocial.history.minutes,20);
 assert.ok(edge(done.state,'m','f').closeness>edge(r.state,'m','f').closeness);
 assert.ok(edge(done.state,'f','m').trust>edge(r.state,'f','m').trust);
 assert.ok(active(next.state).start-r.state.npcSocial.history.lastMinute>=npcSocialRules.cooldown);
});
test('player learning event pauses an ongoing NPC meeting at actual committed time and preserves it on reload',()=>{
 const s=start(game({profile:'full',place:'school',week:weekOf('study')}),'study',{duration:60});
 const a=advance(configure(s),15).state;
 assert.ok(active(a));a.skills.coding=4.99;a.memory.coding=4.99;
 const r=advance(a,10);
 assert.equal(r.code,'EVENT_PENDING');assert.equal(r.state.event,'project');
 assert.ok(r.elapsed>0&&r.elapsed<10);
 assert.equal(r.state.npcSocial.history,null);assert.equal(active(r.state).end,565);
 for(const id of pair)assert.equal(r.npcReports[id].activityMinutes.conversation,r.elapsed);
 const paused=auto(loadMinuteGame(JSON.stringify(r.state)),10);
 assert.equal(paused.elapsed,0);assert.deepEqual(paused.state,r.state);
 const resolved=run(paused.state,{type:'event.resolve',accept:false}).state;
 const done=advance(resolved,10-r.elapsed);
 assert.equal(done.state.timeline.minute,565);assert.equal(done.state.npcSocial.history.minutes,10);
});
test('save validation rejects forged pair reservations, duplicate ownership, private locations and fabricated bonds',()=>{
 const s=meeting();
 for(const mutate of [
  x=>delete x.npcSocial,
  x=>x.npcSocial.active.participants=['m','m'],
  x=>x.npcSocial.active.participants=['m','p'],
  x=>x.npcSocial.active.start++,
  x=>x.npcSocial.active.end++,
  x=>x.npcSocial.active.place='home',
  x=>x.population.actors.f.activity=null,
  x=>x.population.actors.m.activity.end++,
  x=>x.population.actors.m.npcSocial=structuredClone(x.npcSocial),
  x=>x.npcSocial.history={sessions:1,minutes:5,firstMinute:545,lastMinute:550}
 ]){
  const copy=structuredClone(s);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 const done=advance(s,10).state;
 for(const mutate of [
  x=>delete x.relationships.edges[relationshipKey('m','f')],
  x=>x.npcSocial.history=null,
  x=>x.npcSocial.history.lastMinute++,
  x=>x.relationships.edges[relationshipKey('m','f')].kind='friend',
  x=>x.relationships.edges[relationshipKey('m','f')].creditedMinutes=5
 ]){
  const copy=structuredClone(done);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(s)),s);
});
test('one-minute reloads and bulk advance yield identical paired reservations, completion and player pay',()=>{
 const s=configure(start(game(),'work',{duration:60})),whole=advance(s,60);
 let current=s,completed=[],paid=0,receipts=[],npcMinutes={m:0,f:0};
 for(let i=0;i<60;i++){
  const r=advance(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  completed.push(...(r.npcEncountersCompleted??[]));paid+=r.paid;receipts.push(...r.receipts);
  for(const id of pair)npcMinutes[id]+=r.npcReports[id].activityMinutes.conversation??0;
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(completed,whole.npcEncountersCompleted);
 assert.equal(paid,whole.paid);assert.deepEqual(receipts,whole.receipts);
 assert.deepEqual(npcMinutes,{m:10,f:10});
});
test('one natural week creates actual NPC meetings with no player intervention and daily-save parity',t=>{
 const initial=createMinuteGame({profile:'learning',walking:true,population:true,food:true});
 const baseline=auto(initial,10080),s=configure(initial),whole=auto(s,10080);
 let current=s,completed=[],paid=0,receipts=[],shared={m:0,f:0};
 for(let i=0;i<7;i++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  completed.push(...(r.npcEncountersCompleted??[]));paid+=r.paid;receipts.push(...r.receipts);
  for(const id of pair)shared[id]+=r.npcReports[id].activityMinutes.conversation??0;
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(completed,whole.npcEncountersCompleted);
 assert.equal(paid,baseline.paid);assert.equal(paid,1800);assert.deepEqual(receipts,baseline.receipts);
 assert.ok(completed.length>0&&completed.length<=7);
 assert.equal(shared.m,shared.f);assert.equal(shared.m,current.npcSocial.history.minutes);
 assert.equal(whole.npcReports.m.paid,baseline.npcReports.m.paid);
 assert.equal(whole.npcReports.f.paid,baseline.npcReports.f.paid);
 const strip=({population,relationships,npcSocial,...player})=>player;
 assert.deepEqual(strip(current),strip(baseline.state));
 for(let i=1;i<completed.length;i++)assert.ok(completed[i].start-completed[i-1].end>=npcSocialRules.cooldown);
 t.diagnostic(JSON.stringify({meetings:completed.length,sharedMinutes:shared.m,playerPaid:paid,elenaPaid:whole.npcReports.m.paid,
  saraStudy:whole.npcReports.f.activityMinutes.study,playerBalance:current.moneyCents,places:completed.map(x=>x.place),
  closenessMF:relationshipView(current.relationships,'m','f',10080).closeness,closenessFM:relationshipView(current.relationships,'f','m',10080).closeness}));
});

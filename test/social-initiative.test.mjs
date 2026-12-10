import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {npcActor} from '../web/application/minute-population.mjs';
import {initiativeRules,nextInitiativeBoundary,proposeInvitation} from '../web/application/social-initiative.mjs';
import {relationshipKey} from '../web/domain/relationships.mjs';
import {MAX_MINUTE} from '../web/domain/clock.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const game=(options={})=>createMinuteGame({profile:'learning',walking:true,population:true,minute:1140,week:weekOf('rest'),...options});
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const configure=(s,enabled=true)=>run(s,{type:'initiative.configure',enabled}).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const respond=(s,accept)=>run(s,{type:'initiative.respond',accept});
const offer=s=>auto(configure(s),60);
const pending=s=>s.initiative.pending;
const moveNpc=(s,id,place)=>{const n=s.population.actors[id];n.place=place;n.mobility.position={node:place};n.week=weekOf('rest');};
test('initiative is opt-in and configuration preserves the current clock and history',()=>{
 const s=game(),before=structuredClone(s);
 assert.equal(s.initiative,undefined);assert.equal(auto(s,60).state.initiative,undefined);
 reject(createMinuteGame({walking:true}),{type:'initiative.configure',enabled:true},'RELATIONSHIPS_REQUIRED');
 const legacy=structuredClone(s);delete legacy.relationships;
 reject(legacy,{type:'initiative.configure',enabled:true},'RELATIONSHIPS_REQUIRED');
 reject(s,{type:'initiative.configure',enabled:'yes'},'INVALID_INITIATIVE');
 const configured=configure(s);
 assert.deepEqual(configured.initiative,{version:1,startedAt:1140,lastOffered:{},pending:null,enabled:true});
 assert.equal(configured.timeline.minute,s.timeline.minute);assert.deepEqual(configured.relationships,s.relationships);
 assert.deepEqual(s,before);assert.equal(proposeInvitation(configured,minuteActivities,minuteDurations),null);
 assert.deepEqual(loadMinuteGame(JSON.stringify(configured)),configured);
 assert.equal(configure(configured,false).initiative.enabled,false);
});
test('fast-forward stops exactly at the first eligible shared clock boundary with no conversation yet',()=>{
 const s=configure(game()),r=auto(s,120);
 assert.equal(r.code,'INVITATION_PENDING');assert.equal(r.elapsed,15);assert.equal(r.state.timeline.minute,1155);
 assert.deepEqual(pending(r.state),{npcId:'m',minute:1155,duration:10,place:'home'});
 assert.deepEqual(r.state.initiative.lastOffered,{m:1155});
 assert.equal(r.state.timeline.activity.id,'rest');assert.equal(npcActor(r.state,'m').timeline.activity.id,'rest');
 assert.equal(r.state.encounters,undefined);assert.deepEqual(r.state.relationships,s.relationships);
 assert.equal(r.npcReports.m.elapsed,15);assert.equal(r.npcReports.f.elapsed,15);
 assert.equal(r.state.moneyCents,s.moneyCents);
});
test('pending invitation freezes all simulation and persists across reload; only explicit response resolves it',()=>{
 const s=offer(game()).state,before=structuredClone(s),loaded=loadMinuteGame(JSON.stringify(s));
 const r=auto(loaded,10080);
 assert.equal(r.code,'INVITATION_PENDING');assert.equal(r.elapsed,0);assert.deepEqual(r.state,before);assert.deepEqual(r.npcReports,{});
 const a=advance(loaded,1);assert.equal(a.elapsed,0);assert.equal(a.code,'INVITATION_PENDING');
 reject(s,{type:'activity.cancel'},'INVITATION_PENDING');
 reject(s,{type:'encounter.start',npcId:'m',duration:5},'INVITATION_PENDING');
 reject(s,{type:'initiative.configure',enabled:false},'INVITATION_PENDING');
 reject(s,{type:'initiative.respond',accept:'yes'},'INVALID_DECISION');
});
test('declining is neutral, preserves actual activity and prevents same-day repeated offers',()=>{
 const s=offer(game()).state,r=respond(s,false);
 assert.equal(r.elapsed,0);assert.equal(r.state.timeline.minute,1155);assert.equal(pending(r.state),null);
 assert.deepEqual(r.state.relationships,s.relationships);assert.deepEqual(r.state.population,s.population);
 assert.deepEqual(r.state.timeline,s.timeline);assert.equal(r.state.encounters,undefined);
 assert.equal(r.state.moneyCents,s.moneyCents);assert.equal(r.state.initiative.lastOffered.m,1155);
 reject(r.state,{type:'initiative.respond',accept:false},'NO_INVITATION');
 const toggled=configure(configure(r.state,false),true);
 assert.equal(toggled.initiative.lastOffered.m,1155);
 const next=auto(toggled,45);assert.equal(next.elapsed,45);assert.equal(pending(next.state),null);
});
test('accepting uses the existing paired encounter transaction with no free contact before time advances',()=>{
 const s=offer(game()).state,r=respond(loadMinuteGame(JSON.stringify(s)),true);
 assert.equal(r.elapsed,0);assert.equal(pending(r.state),null);
 assert.deepEqual(r.state.encounters.active,{npcId:'m',start:1155,end:1165,place:'home'});
 assert.deepEqual(r.state.encounters.history,{});assert.deepEqual(r.state.relationships,s.relationships);
 assert.equal(r.state.timeline.activity.id,'conversation');assert.equal(npcActor(r.state,'m').timeline.activity.id,'conversation');
 const end=advance(r.state,10);
 assert.equal(end.elapsed,10);assert.equal(end.state.timeline.minute,1165);assert.equal(end.state.encounters.history.m.minutes,10);
 assert.equal(end.npcReports.m.activityMinutes.conversation,10);assert.equal(end.activityMinutes.conversation,10);
 assert.ok(end.state.relationships.edges[relationshipKey('m','p')].closeness>s.relationships.edges[relationshipKey('m','p')].closeness);
 assert.equal(end.state.moneyCents,s.moneyCents);
});
test('acceptance followed by a cancelled session credits only actual minutes and preserves cooldown',()=>{
 const s=respond(offer(game()).state,true).state;
 const partial=advance(s,3).state,cancelled=run(partial,{type:'activity.cancel'}).state;
 assert.equal(cancelled.timeline.minute,1158);assert.equal(cancelled.encounters.history.m.minutes,3);
 assert.equal(cancelled.population.actors.m.activity,null);assert.equal(cancelled.initiative.lastOffered.m,1155);
 assert.equal(cancelled.relationships.edges[relationshipKey('p','m')].anchorMinute,1158);
});
test('public co-location can trigger Sara independently of the family contact; stable tie-break and global cooldown',()=>{
 const s=game({minute:1200,place:'park'});moveNpc(s,'m','park');moveNpc(s,'f','park');
 const first=offer(s);
 assert.equal(pending(first.state).npcId,'f');assert.equal(first.state.timeline.minute,1215);
 const declined=respond(first.state,false).state;
 const quiet=auto(declined,59);
 assert.equal(quiet.elapsed,59);assert.equal(pending(quiet.state),null);
 const second=auto(quiet.state,1);
 assert.equal(second.state.timeline.minute,1275);assert.equal(pending(second.state).npcId,'m');
});
test('no initiative while player is occupied, protected by schedule, in transit, or NPC is remote',()=>{
 const remote=game({minute:1140,place:'park',week:weekOf('rest')});
 // Keep both actors at their private homes throughout this absence fixture.
 // Sara's normal 19:00 travel slot would actually bring her to the park.
 for(const id of ['m','f'])remote.population.actors[id].week=weekOf('rest');
 const cases=[
  game({minute:0,week:weekOf('sleep')}),
  game({minute:540,place:'work',week:weekOf('work')}),
  game({minute:1140,place:'school',week:weekOf('study')}),
  remote
 ];
 for(const s of cases){const r=auto(configure(s),15);assert.equal(r.elapsed,15);assert.equal(pending(r.state),null);}
 const s=configure(game());
 const travelling=run(s,{type:'activity.start',id:'travel',destination:'gym'}).state;
 const r=advance(travelling,15);
 assert.equal(r.elapsed,15);assert.equal(pending(r.state),null);
});
test('an NPC who starts remote can propose only after a real journey to the shared place',()=>{
 const s=configure(game({minute:1140,place:'park',week:weekOf('rest')}));
 assert.equal(npcActor(s,'f').place,'home');
 const before=auto(s,10);
 assert.equal(before.elapsed,10);assert.equal(pending(before.state),null);
 assert.equal(npcActor(before.state,'f').place,null);
 assert.equal(before.npcReports.f.walkedMeters,800);
 const arrived=auto(loadMinuteGame(JSON.stringify(before.state)),5);
 assert.equal(arrived.state.timeline.minute,1155);
 assert.equal(npcActor(arrived.state,'f').place,'park');
 assert.equal(arrived.npcReports.f.walkedMeters,80);
 assert.equal(arrived.code,'INVITATION_PENDING');
 assert.deepEqual(pending(arrived.state),{npcId:'f',minute:1155,duration:10,place:'park'});
 assert.deepEqual(arrived.state.relationships,s.relationships);
});
test('initiative respects urgent needs, recent contact, lower reverse closeness and actual margin',()=>{
 const s=game({minute:1140}),manual=run(s,{type:'encounter.start',npcId:'m',duration:5}).state;
 const contacted=advance(manual,5).state;
 assert.equal(auto(configure(contacted),10).state.initiative.pending,null);
 const limited=game({minute:1170});
 limited.week[1][20]='work';limited.population.actors.m.week[1][20]='work';
 const noTime=auto(configure(limited),15);assert.equal(pending(noTime.state),null);
 const low=game({minute:1140});
 low.relationships.edges[relationshipKey('m','p')].closeness=5000;
 // Family residual remains eligible, but a friend with little closeness
 // will not be prompted just because Alex regards them as a friend.
 const distant=game({minute:1200,place:'park'});moveNpc(distant,'f','park');
 distant.relationships.edges[relationshipKey('f','p')].closeness=2000;
 // Read-only policy fixture, not a forged save accepted by the world.
 distant.initiative={version:1,enabled:true,startedAt:1190,lastOffered:{},pending:null};
 assert.equal(proposeInvitation(distant,minuteActivities,minuteDurations),null);
 const needy=game({minute:1200});needy.needs.hydration=5*6000;
 needy.initiative={version:1,enabled:true,startedAt:1190,lastOffered:{},pending:null};
 assert.equal(proposeInvitation(needy,minuteActivities,minuteDurations),null);
});
test('near horizon boundaries do not exceed the canonical clock',()=>{
 assert.equal(nextInitiativeBoundary(1140),1155);assert.equal(nextInitiativeBoundary(1141),1155);
 assert.equal(nextInitiativeBoundary(MAX_MINUTE),null);
 const s=configure(game({minute:MAX_MINUTE-1,week:weekOf('rest')}));
 const r=auto(s,1);assert.equal(r.state.timeline.minute,MAX_MINUTE);assert.equal(pending(r.state),null);
});
test('invalid saved invitation location, duration, boundary, cooldown and actor duplication are rejected',()=>{
 const s=offer(game()).state;
 for(const change of [
  x=>x.initiative.pending.npcId='f',
  x=>x.initiative.pending.minute++,
  x=>x.initiative.pending.duration=15,
  x=>x.initiative.pending.place='park',
  x=>x.initiative.enabled=false,
  x=>x.initiative.lastOffered.m++,
  x=>x.initiative.startedAt=1155,
  x=>x.population.actors.m.initiative=structuredClone(x.initiative),
  x=>x.week[1][19]='work'
 ]){
  const copy=structuredClone(s);change(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(s)),s);
});
test('one-minute chunks and large jumps stop at the same invitation with identical actor states and ledgers',()=>{
 const s=configure(game({minute:1141})),whole=auto(s,120);
 let state=s,paid=0,minutes=0,npcMinutes=0,receipts=[],decisions=[];
 while(!pending(state)){
  const r=auto(state,1);state=loadMinuteGame(JSON.stringify(r.state));
  minutes+=r.elapsed;paid+=r.paid;npcMinutes+=r.npcReports.m.elapsed;receipts.push(...r.receipts);decisions.push(...r.decisions);
 }
 assert.deepEqual(state,whole.state);assert.equal(minutes,14);assert.equal(minutes,whole.elapsed);
 assert.equal(npcMinutes,whole.elapsed);assert.equal(paid,whole.paid);
 assert.deepEqual(receipts,whole.receipts);assert.deepEqual(decisions,whole.decisions);
});
test('one week with declined invitations preserves every ordinary activity, wage and resource',t=>{
 const initial=game({minute:0,week:undefined,food:true}),base=auto(initial,10080);
 let current=configure(initial),remaining=10080,paid=0,offers=[],receipts=[],meters={walk:0,bike:0,car:0,bus:0};
 while(remaining>0){
  const r=auto(current,remaining);assert.ok(r.elapsed>0,r.code);
  remaining-=r.elapsed;paid+=r.paid;receipts.push(...r.receipts);
  for(const k of Object.keys(meters))meters[k]+=r.travelMeters[k];
  current=loadMinuteGame(JSON.stringify(r.state));
  if(pending(current)){offers.push({...pending(current)});current=respond(current,false).state;}
 }
 const {initiative,...worldState}=current;
 assert.deepEqual(worldState,base.state);
 assert.equal(paid,1800);assert.deepEqual(receipts,base.receipts);assert.deepEqual(meters,base.travelMeters);
 assert.ok(offers.length>0&&offers.length<=14);
 for(let i=1;i<offers.length;i++)assert.ok(offers[i].minute-offers[i-1].minute>=initiativeRules.globalCooldown);
 for(const id of ['m','f']){
  const times=offers.filter(o=>o.npcId===id).map(o=>o.minute);
  for(let i=1;i<times.length;i++)assert.ok(times[i]-times[i-1]>=initiativeRules.cooldown);
 }
 t.diagnostic(JSON.stringify({offers:offers.length,paid,elena:offers.filter(o=>o.npcId==='m').length,sara:offers.filter(o=>o.npcId==='f').length,balance:current.moneyCents,eaten:current.food.eaten}));
});

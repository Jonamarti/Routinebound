import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {npcActor} from '../web/application/minute-population.mjs';
import {encounterAvailability} from '../web/application/minute-encounters.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const game=(options={})=>createMinuteGame({profile:'learning',walking:true,population:true,minute:1140,week:weekOf('rest'),...options});
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const talk=(s,npcId='m',duration=5)=>run(s,{type:'encounter.start',npcId,duration});
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const availability=(s,id='m')=>encounterAvailability(s,id,minuteActivities,minuteDurations);
test('shared conversation requires a real participant and is not an ordinary independent action',()=>{
 const s=game(),before=structuredClone(s);
 assert.deepEqual(availability(s),{availableMinutes:15,code:'OK'});
 reject(s,{type:'activity.start',id:'conversation',duration:5},'ENCOUNTER_REQUIRED');
 reject(s,{type:'routine.set',day:1,hour:19,id:'conversation'},'INVALID_SLOT');
 reject(s,{type:'encounter.start',npcId:'p',duration:5},'UNKNOWN_NPC');
 reject(s,{type:'encounter.start',npcId:'m',duration:3},'INVALID_ENCOUNTER_DURATION');
 reject(createMinuteGame({walking:true}),{type:'encounter.start',npcId:'m',duration:5},'POPULATION_DISABLED');
 assert.deepEqual(s,before);
});
test('private home and remote identity do not authorize a conversation',()=>{
 const s=game();
 assert.equal(availability(s,'f').code,'NPC_NOT_NEARBY');
 reject(s,{type:'encounter.start',npcId:'f',duration:5},'NPC_NOT_NEARBY');
 reject(game({place:'school'}),{type:'encounter.start',npcId:'m',duration:5},'NPC_NOT_NEARBY');
});
test('idle NPC at a protected scheduled duty is not available even before their activity begins',()=>{
 for(const minute of [0,540]){
  const s=game({minute});
  assert.equal(availability(s).code,'NPC_BUSY');
  reject(s,{type:'encounter.start',npcId:'m',duration:5},'NPC_BUSY');
 }
 const thirsty=game();thirsty.population.actors.m.needs.hydration=20*6000;
 reject(thirsty,{type:'encounter.start',npcId:'m',duration:5},'NPC_BUSY');
});
test('a moving pedestrian is perceptible but not stopped by a conversation request',()=>{
 const s=game({minute:480});
 const a=run(s,{type:'activity.start',id:'travel',destination:'work'}).state;
 const r=advance(a,4);
 assert.deepEqual(currentWalkingPosition(npcActor(r.state,'m')),{edge:'home:work',offset:320});
 assert.equal(availability(r.state).code,'NPC_IN_TRANSIT');
 reject(r.state,{type:'encounter.start',npcId:'m',duration:5},'NPC_IN_TRANSIT');
});
test('protected active player work and NPC work cannot be interrupted',()=>{
 let s=game({minute:540,place:'work'});
 s.population.actors.m.place='work';s.population.actors.m.mobility.position={node:'work'};
 const busy=auto(s,1).state;
 assert.equal(npcActor(busy,'m').timeline.activity.id,'work');
 reject(busy,{type:'encounter.start',npcId:'m',duration:5},'NPC_BUSY');
 s=game({place:'work'});s.population.actors.m.place='work';s.population.actors.m.mobility.position={node:'work'};
 const working=run(s,{type:'activity.start',id:'work',duration:60}).state;
 reject(working,{type:'encounter.start',npcId:'m',duration:5},'ACTIVITY_BUSY');
});
test('starting a conversation replaces flexible rest in both actors atomically at zero elapsed time',()=>{
 const s=auto(game(),5).state;
 assert.equal(s.timeline.activity.id,'rest');assert.equal(npcActor(s,'m').timeline.activity.id,'rest');
 const r=talk(s,'m',10);
 assert.equal(r.elapsed,0);assert.equal(r.state.moneyCents,s.moneyCents);
 assert.deepEqual(r.state.encounters.active,{npcId:'m',start:1145,end:1155,place:'home'});
 assert.deepEqual(r.state.encounters.history,{});
 for(const a of [r.state,npcActor(r.state,'m')]){
  assert.equal(a.timeline.activity.id,'conversation');assert.equal(a.timeline.activity.start,1145);assert.equal(a.timeline.activity.end,1155);
 }
 assert.deepEqual(r.state.population.actors.f,s.population.actors.f);
 reject(r.state,{type:'encounter.start',npcId:'m',duration:5},'ENCOUNTER_BUSY');
});
test('both actors share the same minutes and practice social skill without earning wages or paying twice',()=>{
 const s=talk(game(),'m',10).state,part=advance(s,4);
 assert.equal(part.state.timeline.minute,1144);
 assert.equal(part.activityMinutes.conversation,4);assert.equal(part.npcReports.m.activityMinutes.conversation,4);
 assert.equal(part.paid,0);assert.equal(part.npcReports.m.paid,0);
 assert.equal(part.receipts.length,0);assert.equal(part.npcReports.m.receipts.length,0);
 assert.ok(part.state.skills.social>s.skills.social);
 assert.ok(npcActor(part.state,'m').skills.social>npcActor(s,'m').skills.social);
 assert.deepEqual(part.state.encounters.history,{});
 const r=advance(loadMinuteGame(JSON.stringify(part.state)),6);
 assert.equal(r.state.timeline.minute,1150);assert.equal(r.state.timeline.activity,null);
 assert.equal(npcActor(r.state,'m').timeline.activity,null);
 assert.deepEqual(r.state.encounters,{active:null,history:{m:{sessions:1,minutes:10,lastMinute:1150}}});
 assert.deepEqual(r.encounterCompleted,{npcId:'m',minutes:10,minute:1150,cancelled:false});
 assert.equal(r.state.moneyCents,s.moneyCents);
});
test('zero-time cancellation creates no history; partial cancellation counts exactly elapsed time and releases both actors',()=>{
 const s=talk(game(),'m',15).state;
 const immediate=run(s,{type:'encounter.cancel'});
 assert.deepEqual(immediate.state.encounters,{active:null,history:{}});
 const part=advance(s,3).state;
 const r=run(loadMinuteGame(JSON.stringify(part)),{type:'activity.cancel'});
 assert.equal(r.elapsed,0);assert.equal(r.state.timeline.minute,1143);
 assert.equal(r.state.timeline.activity,null);assert.equal(npcActor(r.state,'m').timeline.activity,null);
 assert.deepEqual(r.state.encounters.history.m,{sessions:1,minutes:3,lastMinute:1143});
 assert.deepEqual(r.encounterCompleted,{npcId:'m',minutes:3,minute:1143,cancelled:true});
 reject(r.state,{type:'encounter.cancel'},'NO_ENCOUNTER');
 const again=advance(talk(r.state,'m',5).state,5);
 assert.deepEqual(again.state.encounters.history.m,{sessions:2,minutes:8,lastMinute:1148});
});
test('conversation cannot consume reserved departure for work; a shorter session preserves full paid hour',()=>{
 const s=game({minute:1182});
 s.population.actors.m.week[1][20]='work';
 assert.deepEqual(availability(s),{availableMinutes:6,code:'OK'});
 reject(s,{type:'encounter.start',npcId:'m',duration:10},'NPC_NO_TIME');
 const r=auto(talk(s,'m',5).state,78);
 assert.equal(r.state.timeline.minute,1260);
 assert.deepEqual(r.npcReports.m.activityMinutes,{conversation:5,rest:1,travel:12,work:60});
 assert.equal(r.npcReports.m.paid,60);assert.equal(npcActor(r.state,'m').moneyCents,'45900');
 assert.equal(r.state.encounters.history.m.minutes,5);
});
test('public co-location allows Sara independently of the private dwelling and keeps histories distinct',()=>{
 const s=game({minute:1200,place:'park'});
 for(const id of ['m','f']){
  s.population.actors[id].place='park';s.population.actors[id].mobility.position={node:'park'};
  s.population.actors[id].week[1][20]='social';
 }
 const first=advance(talk(s,'f',5).state,5).state;
 const second=advance(talk(first,'m',10).state,10).state;
 assert.deepEqual(second.encounters.history,{f:{sessions:1,minutes:5,lastMinute:1205},m:{sessions:1,minutes:10,lastMinute:1215}});
});
test('save validation rejects unmatched participants, forged time, location and history',()=>{
 const s=advance(talk(game(),'m',10).state,2).state;
 for(const change of [
  x=>delete x.encounters,
  x=>x.encounters.active.npcId='f',
  x=>x.encounters.active.end++,
  x=>x.population.actors.m.activity=null,
  x=>x.population.actors.m.activity.end++,
  x=>x.population.actors.m.place='work',
  x=>x.population.actors.f.activity=structuredClone(x.population.actors.m.activity),
  x=>x.encounters.history.m={sessions:1,minutes:10,lastMinute:999999},
  x=>x.encounters.history.m={sessions:0,minutes:1,lastMinute:1000}
 ]){
  const copy=structuredClone(s);change(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(s)),s);
});
test('one continuous advance and one-minute saved advances commit the same single shared encounter',()=>{
 const s=talk(game(),'m',15).state,whole=auto(s,120);
 let current=s,completed=[],minutes=0,npcMinutes=0,receipts=[],npcReceipts=[];
 for(let i=0;i<120;i++){
  const r=auto(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  if(r.encounterCompleted)completed.push(r.encounterCompleted);
  minutes+=r.activityMinutes.conversation??0;npcMinutes+=r.npcReports.m.activityMinutes.conversation??0;
  receipts.push(...r.receipts);npcReceipts.push(...r.npcReports.m.receipts);
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(completed,[whole.encounterCompleted]);
 assert.equal(minutes,15);assert.equal(npcMinutes,15);
 assert.deepEqual(receipts,whole.receipts);assert.deepEqual(npcReceipts,whole.npcReports.m.receipts);
});

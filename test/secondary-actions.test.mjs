import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {npcActor} from '../web/application/minute-population.mjs';
import {secondaryEncounterAvailability} from '../web/application/minute-encounters.mjs';
import {minuteAttention} from '../web/domain/secondary-actions.mjs';
import {planMinuteFood,preparedPortions,validateMinuteFood} from '../web/domain/minute-food.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const drink=s=>run(s,{type:'secondary.start',id:'water'}).state;
const talk=(s,id='m',duration=10)=>run(s,{type:'encounter.start',npcId:id,duration,mode:'secondary'}).state;
function shared(id='work',place='work',minute=540,params={},profile='learning'){
 const s=createMinuteGame({profile,walking:true,population:true,place,minute,week:weekOf(id)});
 const npc=s.population.actors.m;
 npc.place=place;npc.mobility.position={node:place};npc.week=weekOf(id);
 return advance(start(s,id,params),1).state;
}
test('water adds only its discrete benefit inside one paid minute; no new clock or second physiology tick',()=>{
 const s=createMinuteGame({profile:'basic',place:'work'});s.needs.hydration=20*6000;
 const a=start(s,'work',{duration:480}),b=drink(a);
 assert.equal(b.timeline.minute,0);assert.equal(b.moneyCents,'45000');
 assert.deepEqual(b.timeline.activity.secondary,{id:'water',start:0,end:1});
 assert.deepEqual(b.needs,a.needs);
 const r=advance(loadMinuteGame(JSON.stringify(b)),1),normal=advance(a,1);
 assert.equal(r.elapsed,1);assert.equal(r.paid,1);assert.equal(r.practice,1);
 assert.deepEqual(r.secondaryMinutes,{water:1});assert.equal(r.secondaryPractice,0);
 assert.deepEqual(r.activityMinutes,{work:1});assert.equal(r.state.moneyCents,'45015');
 assert.equal(r.state.needs.hydration,20*6000-250+50*6000);
 for(const k of Object.keys(s.needs).filter(k=>k!=='hydration'))assert.equal(r.state.needs[k],normal.state.needs[k]);
 assert.deepEqual(r.state.timeline,normal.state.timeline);assert.deepEqual(r.receipts,normal.receipts);
});
test('drinking while cooking keeps recipe duration, inventory, and completion transaction identical',()=>{
 const s=createMinuteGame({profile:'basic',food:true});
 s.needs.hydration=30*6000;
 s.food=planMinuteFood(s.food,'domestic.buy',{quantities:{rice:2,vegetables:2}},0,'work',s.moneyCents).food;
 s.food=planMinuteFood(s.food,'domestic.store',{},0,'home',s.moneyCents).food;
 const a=start(s,'domestic.cook',{quantity:2}),b=drink(a);
 const normal=advance(a,42),r=advance(b,42);
 assert.equal(r.elapsed,42);assert.equal(r.state.timeline.minute,42);
 assert.equal(r.state.timeline.activity,null);assert.deepEqual(r.activityMinutes,{'domestic.cook':42});
 assert.deepEqual(r.secondaryMinutes,{water:1});assert.deepEqual(r.state.food,normal.state.food);
 assert.deepEqual(r.foodMovements,normal.foodMovements);assert.deepEqual(r.receipts,normal.receipts);
 assert.equal(preparedPortions(r.state.food),2);assert.ok(validateMinuteFood(r.state.food,42));
 assert.ok(r.state.needs.hydration>normal.state.needs.hydration);
});
test('incompatible actions, occupied secondary slot, and unpaired conversation are rejected without effects',()=>{
 const s=createMinuteGame({walking:true});
 reject(s,{type:'secondary.start',id:'water'},'SECONDARY_INCOMPATIBLE');
 reject(start(s,'sleep'),{type:'secondary.start',id:'water'},'SECONDARY_INCOMPATIBLE');
 reject(start(s,'travel',{destination:'work'}),{type:'secondary.start',id:'water'},'SECONDARY_INCOMPATIBLE');
 reject(start(s,'rest'),{type:'secondary.start',id:'water',duration:2},'INVALID_SECONDARY_DURATION');
 reject(start(s,'rest'),{type:'secondary.start',id:'unknown'},'UNKNOWN_SECONDARY');
 reject(drink(start(s,'rest')),{type:'secondary.start',id:'water'},'SECONDARY_INCOMPATIBLE');
 reject(start(s,'rest'),{type:'secondary.start',id:'conversation',duration:5},'ENCOUNTER_REQUIRED');
 reject(start(s,'rest'),{type:'secondary.cancel'},'NO_SECONDARY');
});
test('cancelling an unelapsed drink does not hydrate, and primary completion clears the slot',()=>{
 const a=start(createMinuteGame(),'rest',{duration:1}),b=drink(a);
 const cancel=run(b,{type:'secondary.cancel'}).state;
 assert.deepEqual(cancel,a);assert.deepEqual(advance(cancel,1),advance(a,1));
 const r=advance(b,1);
 assert.equal(r.state.timeline.activity,null);assert.deepEqual(r.secondaryMinutes,{water:1});
});
test('eight-hour shift retains all 480 paid minutes and salary while sharing ten minutes of conversation',t=>{
 const s=shared('work','work',540,{duration:480});
 const normal=advance(s,479),a=talk(s);
 assert.equal(a.timeline.minute,541);assert.equal(a.timeline.activity.id,'work');
 assert.equal(a.timeline.activity.end,1020);
 assert.equal(npcActor(a,'m').timeline.activity.id,'work');
 assert.equal(a.encounters.active.mode,'secondary');
 const r=advance(loadMinuteGame(JSON.stringify(a)),479);
 assert.equal(r.elapsed+1,480);assert.equal(r.paid+1,480);assert.equal(r.practice+1,475);
 assert.equal(r.secondaryPractice,5);assert.deepEqual(r.secondaryMinutes,{conversation:10});
 assert.deepEqual(r.activityMinutes,{work:479});assert.deepEqual(r.receipts,normal.receipts);
 assert.equal(r.state.moneyCents,'52200');assert.equal(npcActor(r.state,'m').moneyCents,'52200');
 assert.equal(r.npcReports.m.paid+1,480);assert.equal(r.npcReports.m.practice+1,475);
 assert.equal(r.npcReports.m.secondaryPractice,5);
 assert.equal(r.state.encounters.history.m.minutes,10);assert.equal(r.state.encounters.active,null);
 assert.ok(r.state.skills.social>normal.state.skills.social);
 t.diagnostic(JSON.stringify({elapsed:480,paid:480,primaryPractice:475,socialPractice:5,sharedMinutes:10,wageCents:7200}));
});
test('partial primary dedication is halved during conversation without parity aliasing or double learning',()=>{
 const s=shared('study','school',600,{duration:60,practicePercent:50});
 const normal=advance(s,59),r=advance(talk(s),59);
 assert.equal(r.elapsed,59);assert.equal(r.practice,27);assert.equal(r.secondaryPractice,8);
 assert.equal(normal.practice,30);assert.ok(r.state.skills.coding<normal.state.skills.coding);
 assert.ok(r.state.skills.social>normal.state.skills.social);assert.equal(r.state.moneyCents,normal.state.moneyCents);
 const a={start:0,end:60,practicePercent:50,secondary:{id:'conversation',start:1,end:11}};
 let primary=0,social=0;
 for(let m=1;m<11;m++){const q=minuteAttention(a,m);primary+=Number(q.primary);social+=Number(q.social);}
 assert.equal(primary,2);assert.equal(social,8);
});
test('ten minutes of talk during training allocate exactly five to each skill and retain normal activity length',()=>{
 const s=shared('train','gym',600,{duration:60}),a=talk(s),r=advance(a,10),normal=advance(s,10);
 assert.equal(r.state.timeline.minute,611);assert.equal(r.state.timeline.activity.id,'train');
 assert.equal(r.state.timeline.activity.end,660);
 assert.equal(r.practice,5);assert.equal(r.secondaryPractice,5);
 assert.equal(r.npcReports.m.practice,5);assert.equal(r.npcReports.m.secondaryPractice,5);
 assert.ok(r.state.skills.judo<normal.state.skills.judo);assert.ok(r.state.skills.social>normal.state.skills.social);
 assert.deepEqual(r.state.needs,normal.state.needs);
});
test('secondary conversation requires actual local participants, compatible primary activities and sufficient remaining time',()=>{
 const s=shared('work','work',540,{duration:6});
 assert.deepEqual(secondaryEncounterAvailability(s,'m'),{availableMinutes:5,code:'OK'});
 reject(s,{type:'encounter.start',npcId:'m',duration:10,mode:'secondary'},'NPC_NO_TIME');
 reject(s,{type:'encounter.start',npcId:'f',duration:5,mode:'secondary'},'NPC_NOT_NEARBY');
 reject(drink(s),{type:'encounter.start',npcId:'m',duration:5,mode:'secondary'},'SECONDARY_INCOMPATIBLE');
 const r=advance(talk(s,'m',5),5);
 assert.equal(r.state.timeline.activity,null);
 assert.equal(npcActor(r.state,'m').timeline.activity.id,'work');
 assert.equal(npcActor(r.state,'m').timeline.activity.secondary,undefined);
 assert.equal(r.state.encounters.history.m.minutes,5);
});
test('ending talk preserves both primary activities; cancelling primary releases only the other secondary',()=>{
 const s=shared('work','work',540,{duration:60}),a=talk(s),part=advance(a,3).state;
 const stopped=run(part,{type:'secondary.cancel'}).state;
 for(const actor of [stopped,npcActor(stopped,'m')]){
  assert.equal(actor.timeline.activity.id,'work');assert.equal(actor.timeline.activity.end,600);
  assert.equal(actor.timeline.activity.secondary,undefined);
 }
 assert.equal(stopped.encounters.history.m.minutes,3);
 const cancelled=run(part,{type:'activity.cancel'}).state;
 assert.equal(cancelled.timeline.activity,null);
 assert.equal(npcActor(cancelled,'m').timeline.activity.id,'work');
 assert.equal(npcActor(cancelled,'m').timeline.activity.secondary,undefined);
 assert.deepEqual(cancelled.encounters.history,stopped.encounters.history);
 assert.deepEqual(cancelled.relationships,stopped.relationships);
 const immediate=run(a,{type:'encounter.cancel'}).state;
 assert.deepEqual(immediate.relationships,s.relationships);assert.deepEqual(immediate.encounters.history,{});
});
test('learning event pauses both actors during a secondary conversation and resumes the same interval',()=>{
 const s=shared('study','school',600,{duration:60},'full');
 s.skills.coding=4.99;s.memory.coding=4.99;
 const a=talk(s),r=advance(a,10);
 assert.equal(r.code,'EVENT_PENDING');assert.equal(r.state.event,'project');
 assert.ok(r.elapsed>0&&r.elapsed<10);
 assert.equal(r.state.encounters.active.end,611);
 assert.equal(r.npcReports.m.elapsed,r.elapsed);
 const paused=auto(loadMinuteGame(JSON.stringify(r.state)),10);
 assert.equal(paused.elapsed,0);assert.deepEqual(paused.state,r.state);
 const resolved=run(paused.state,{type:'event.resolve',accept:false}).state;
 const end=advance(resolved,10-r.elapsed);
 assert.equal(end.state.timeline.minute,611);assert.equal(end.state.encounters.history.m.minutes,10);
 assert.equal(end.state.timeline.activity.id,'study');
});
test('forged secondary actions or unmatched shared reservations cannot be loaded',()=>{
 const s=talk(shared('work','work',540,{duration:60}));
 for(const mutate of [
  x=>delete x.encounters,
  x=>x.timeline.activity.secondary.end++,
  x=>x.timeline.activity.secondary.start=539,
  x=>x.timeline.activity.secondary.id='water',
  x=>delete x.population.actors.m.activity.secondary,
  x=>x.population.actors.m.activity.secondary.end++,
  x=>x.encounters.active.mode='invented'
 ]){
  const copy=structuredClone(s);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(s)),s);
});
test('aligned invitation slicing, bulk advances and minute-by-minute reloads conserve shared attention and money',()=>{
 const startState=shared('work','work',540,{duration:60});
 const s=talk(run(startState,{type:'initiative.configure',enabled:true}).state,'m',15),whole=auto(s,59);
 let current=s,paid=0,practice=0,social=0,sharedMinutes=0,npcSocial=0,receipts=[];
 for(let i=0;i<59;i++){
  const r=auto(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  paid+=r.paid;practice+=r.practice;social+=r.secondaryPractice??0;sharedMinutes+=r.secondaryMinutes?.conversation??0;
  npcSocial+=r.npcReports.m.secondaryPractice??0;receipts.push(...r.receipts);
 }
 assert.deepEqual(current,whole.state);assert.equal(paid,whole.paid);assert.equal(practice,whole.practice);
 assert.equal(social,whole.secondaryPractice);assert.equal(sharedMinutes,15);assert.equal(npcSocial,whole.npcReports.m.secondaryPractice);
 assert.deepEqual(receipts,whole.receipts);assert.equal(current.encounters.history.m.minutes,15);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {npcActor,npcWeek,populationIds} from '../web/application/minute-population.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
import {clockParts,MAX_MINUTE} from '../web/domain/clock.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const game=(options={})=>createMinuteGame({profile:'basic',walking:true,population:true,...options});
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const record=(s,id)=>s.population.actors[id];
test('population opt-in uses existing identities and separate actor state, without storing independent current clocks',()=>{
 const s=game(),old=createMinuteGame({walking:true});
 assert.deepEqual(Object.keys(s.population.actors),populationIds);
 for(const id of populationIds){
  const n=npcActor(s,id);
  assert.equal(n.timeline.minute,s.timeline.minute);assert.equal(n.place,'home');
  assert.equal(n.food,null);assert.equal(n.event,null);
  assert.deepEqual(n.week,npcWeek(id));assert.equal(Object.hasOwn(record(s,id),'timeline'),false);
 }
 assert.equal(npcActor(s,'m').moneyCents,'45000');assert.equal(npcActor(s,'f').moneyCents,'60000');
 assert.equal(npcActor(s,'p'),null);assert.equal(old.population,undefined);
 const enabled=run(old,{type:'population.enable'});
 assert.equal(enabled.elapsed,0);assert.equal(enabled.state.moneyCents,old.moneyCents);
 assert.deepEqual(enabled.npcReports,{});
 reject(enabled.state,{type:'population.enable'},'POPULATION_ALREADY_ENABLED');
 reject(createMinuteGame(),{type:'population.enable'},'MOBILITY_DISABLED');
 reject(start(old,'rest'),{type:'population.enable'},'ACTIVITY_BUSY');
});
test('late activation initializes once at the current clock without inventing wages or elapsed history',()=>{
 const s=createMinuteGame({walking:true,minute:617}),r=run(s,{type:'population.enable'});
 assert.equal(r.state.timeline.minute,617);assert.equal(r.state.moneyCents,s.moneyCents);
 assert.equal(npcActor(r.state,'m').timeline.minute,617);
 assert.equal(npcActor(r.state,'m').moneyCents,'45000');
 assert.equal(npcActor(r.state,'m').timeline.activity,null);
 assert.deepEqual(loadMinuteGame(JSON.stringify(r.state)),r.state);
});
test('same canonical minute advances both independent activities and preserves physical travel mid-route',()=>{
 const s=game({minute:480,week:weekOf('rest')});
 const a=start(s,'rest',{duration:60}),r=advance(a,4);
 assert.equal(r.elapsed,4);assert.equal(r.state.place,'home');
 const m=npcActor(r.state,'m');
 assert.equal(m.timeline.activity.id,'travel');assert.equal(m.timeline.activity.destination,'work');
 assert.equal(m.timeline.minute,484);assert.equal(m.place,null);
 assert.deepEqual(currentWalkingPosition(m),{edge:'home:work',offset:320});
 assert.equal(r.npcReports.m.walkedMeters,320);assert.equal(r.npcReports.m.paid,0);
 assert.equal(npcActor(r.state,'f').timeline.activity.id,'hygiene');
 const end=advance(loadMinuteGame(JSON.stringify(r.state)),8);
 assert.equal(npcActor(end.state,'m').place,'work');assert.equal(npcActor(end.state,'m').timeline.minute,492);
 assert.equal(end.npcReports.m.walkedMeters,640);assert.equal(end.npcReports.m.paid,0);
 assert.equal(end.state.moneyCents,s.moneyCents);
});
test('NPC wages accrue only at the actual workplace and do not enter the player ledger',()=>{
 const s=game({minute:480,week:weekOf('rest')});
 const r=auto(s,120);
 assert.equal(r.state.timeline.minute,600);assert.equal(r.paid,0);
 assert.equal(r.state.moneyCents,'45000');assert.equal(r.receipts.length,0);
 const m=npcActor(r.state,'m'),f=npcActor(r.state,'f');
 assert.equal(m.place,'work');assert.equal(m.moneyCents,'45900');
 assert.equal(r.npcReports.m.paid,60);assert.equal(r.npcReports.m.activityMinutes.work,60);
 assert.equal(f.place,'school');assert.equal(f.moneyCents,'60000');
 assert.equal(r.npcReports.f.paid,0);
 assert.equal(r.npcReports.m.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),900n);
 assert.equal(r.npcReports.f.receipts.length,0);
});
test('all no-time commands and rejected actions leave both NPC states unchanged',()=>{
 const s=game();
 const r=run(s,{type:'routine.set',day:1,hour:0,id:'rest'});
 assert.equal(r.elapsed,0);assert.deepEqual(r.state.population,s.population);assert.deepEqual(r.npcReports,{});
 const a=start(r.state,'water');
 assert.deepEqual(a.population,s.population);
 const cancelled=run(a,{type:'activity.cancel'});
 assert.deepEqual(cancelled.state.population,s.population);
 reject(s,{type:'activity.start',id:'work'},'WRONG_LOCATION');
 assert.deepEqual(s.population,game().population);
});
test('player event interrupts the whole population exactly at committed time; resolving consumes no time',()=>{
 const s=game({profile:'full',minute:600,place:'school'});
 s.skills.coding=4.99;s.memory.coding=4.99;
 const a=start(s,'study',{duration:60}),r=advance(a,60);
 assert.equal(r.code,'EVENT_PENDING');assert.equal(r.state.event,'project');
 assert.ok(r.elapsed>0&&r.elapsed<60);
 assert.equal(r.npcReports.m.elapsed,r.elapsed);assert.equal(r.npcReports.f.elapsed,r.elapsed);
 const paused=auto(r.state,60);
 assert.equal(paused.elapsed,0);assert.deepEqual(paused.state.population,r.state.population);
 const resolved=run(paused.state,{type:'event.resolve',accept:false});
 assert.equal(resolved.elapsed,0);assert.deepEqual(resolved.state.population,r.state.population);
 const end=advance(resolved.state,60-r.elapsed);
 assert.equal(end.state.timeline.minute,660);assert.equal(npcActor(end.state,'m').timeline.minute,660);
});
test('NPC with insufficient funds can continue time without inventing food or wages',()=>{
 const s=game({minute:420,week:weekOf('rest')});record(s,'f').moneyCents='0';
 const r=auto(s,60);
 assert.equal(r.state.timeline.minute,480);assert.equal(npcActor(r.state,'f').moneyCents,'0');
 assert.equal(r.npcReports.f.activityMinutes.eat??0,0);
 assert.equal(r.npcReports.f.paid,0);assert.equal(r.npcReports.f.elapsed,60);
 assert.equal(r.npcReports.f.receipts.length,0);
});
test('private apartments do not reveal another resident, and selecting a map destination cannot reveal a remote contact',()=>{
 const s=game();
 assert.deepEqual(localNpcContacts(s).map(x=>x.id),['m']);
 const elsewhere=game({place:'work'});
 assert.deepEqual(localNpcContacts(elsewhere),[]);
 assert.deepEqual(localNpcContacts(createMinuteGame({walking:true})),[]);
 const r=auto(game({minute:480,week:weekOf('rest')}),120);
 assert.deepEqual(localNpcContacts(r.state),[]);
 assert.equal(npcActor(r.state,'m').place,'work');
 assert.equal(npcActor(r.state,'f').place,'school');
});
test('pedestrian proximity derives from real edge offsets, not remote known identity',()=>{
 const s=game({minute:480});
 const a=start(s,'travel',{destination:'work',mode:'walk'});
 const r=advance(a,4);
 const nearby=localNpcContacts(r.state);
 assert.deepEqual(nearby.map(x=>[x.id,x.context]),[['m','street']]);
 assert.deepEqual(nearby[0].position,{edge:'home:work',offset:320});
 assert.equal(Object.hasOwn(nearby[0],'destination'),false);
 assert.equal(Object.hasOwn(nearby[0],'moneyCents'),false);
 const end=advance(r.state,8);
 assert.deepEqual(localNpcContacts(end.state).map(x=>[x.id,x.context]),[['m','place']]);
});
test('invalid saved NPC identity, duplicated clocks, forged location and nested population are rejected',()=>{
 const s=game({minute:480});
 const moving=auto(s,4).state;
 for(const change of [
  x=>delete x.population.actors.f,
  x=>x.population.actors.p=structuredClone(x.population.actors.m),
  x=>x.population.actors.m.timeline={minute:484},
  x=>x.population.actors.m.population={},
  x=>x.population.actors.m.place='work',
  x=>x.population.actors.m.activity.end++,
  x=>x.population.actors.m.modules.events=true,
  x=>x.population.actors.m.moneyCents='NaN',
  x=>x.population.actors.f.mobility.bicycle={position:{node:'home'}}
 ]){
  const copy=structuredClone(moving);change(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(moving)),moving);
});
test('weekly NPC simulation is invariant to daily chunks, save reload and independent actor ordering',t=>{
 const s=game({food:true}),whole=auto(s,10080);
 let current=s;
 const combined=Object.fromEntries(populationIds.map(id=>[id,{elapsed:0,paid:0,walkedMeters:0,receipts:[],decisions:[],activityMinutes:{}}]));
 for(let i=0;i<7;i++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  for(const id of populationIds){
   const sum=combined[id],p=r.npcReports[id];
   for(const k of ['elapsed','paid','walkedMeters'])sum[k]+=p[k];
   sum.receipts.push(...p.receipts);sum.decisions.push(...p.decisions);
   for(const [k,v] of Object.entries(p.activityMinutes))sum.activityMinutes[k]=(sum.activityMinutes[k]??0)+v;
  }
 }
 assert.deepEqual(current,whole.state);
 for(const id of populationIds){
  const {practice,...r}=whole.npcReports[id];assert.deepEqual(combined[id],r);
  const a=npcActor(whole.state,id);
  t.diagnostic(JSON.stringify({id,paid:r.paid,study:r.activityMinutes.study??0,walkedMeters:r.walkedMeters,health:a.needs.health/6000,balance:a.moneyCents,skills:a.skills}));
  assert.ok(a.needs.health>0);assert.ok(r.walkedMeters>0);
 }
 assert.equal(whole.npcReports.m.paid,2400);assert.equal(whole.npcReports.f.paid,0);
 assert.equal(whole.npcReports.f.activityMinutes.study,1200);
 assert.equal(whole.paid,1800);
});
test('near finite clock horizon actors still commit exactly the same elapsed interval',()=>{
 const s=game({minute:MAX_MINUTE-1,week:weekOf('rest')});
 const r=auto(s,1);
 assert.equal(r.state.timeline.minute,MAX_MINUTE);
 for(const id of populationIds)assert.equal(r.npcReports[id].elapsed,1);
});

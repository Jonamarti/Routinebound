import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {npcDetailPlan} from '../web/application/npc-detail.mjs';
import {localNpcContact,localNpcContacts} from '../web/application/npc-perception.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {playerKnowledge} from '../web/domain/npc-identities.mjs';
import {proposeInvitation} from '../web/application/social-initiative.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const game=(options={})=>createMinuteGame({profile:'learning',walking:true,population:true,...options});
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const expand=s=>run(s,{type:'neighborhood.enable'}).state;
const reload=s=>loadMinuteGame(JSON.stringify(s));
function moveNpc(s,id,place,slot='rest'){
 const n=s.population.actors[id];n.place=place;n.mobility.position={node:place};n.week=weekOf(slot);
}
function plan(s){
 const before=JSON.stringify(s),p=npcDetailPlan(s),ids=activePopulationIds(s.population);
 assert.equal(p.minute,s.timeline.minute);
 assert.equal(new Set([...p.lod0,...p.lod1]).size,ids.length);
 assert.deepEqual([...p.lod0,...p.lod1].sort(),[...ids].sort());
 assert.deepEqual(p.local,localNpcContacts(s));
 for(const id of ids)assert.deepEqual(localNpcContact(s,id),p.local.find(n=>n.id===id)??null);
 assert.equal(localNpcContact(s,'missing'),null);
 assert.equal(JSON.stringify(s),before);
 return p;
}
test('detail plan is empty without autonomous population and partitions existing private dwellings',()=>{
 const empty=createMinuteGame({walking:true});
 assert.deepEqual(plan(empty),{minute:0,local:[],lod0:[],lod1:[]});
 const s=expand(game()),p=plan(s);
 assert.deepEqual(p.lod0,['m']);assert.deepEqual(p.lod1,['f','n1','n2']);
 assert.deepEqual(p.local.map(n=>n.id),['m']);
 assert.ok(playerKnowledge(s,'f'));assert.equal(playerKnowledge(s,'n1'),null);
 assert.deepEqual(plan(reload(s)),p);
});
test('unknown public residents receive detail without revealing identity or fabricating contact',()=>{
 const s=expand(game({place:'park',minute:1200,week:weekOf('rest')}));
 moveNpc(s,'n1','park');moveNpc(s,'n2','park');
 const p=plan(s);
 assert.deepEqual(p.lod0,['n1','n2']);assert.deepEqual(p.lod1,['m','f']);
 assert.deepEqual(p.local.map(n=>n.name),['Persona con chaqueta azul','Persona con mochila verde']);
 assert.equal(playerKnowledge(s,'n1'),null);assert.equal(s.encounters,undefined);
 assert.deepEqual(plan(reload(s)),p);
});
test('direct perception equals complete local projection on a real shared route and arrival',()=>{
 let s=start(game({minute:480}),'travel',{destination:'work',mode:'walk'});
 for(let i=0;i<12;i++){
  const p=plan(s);
  if(i>=1)assert.ok(p.lod0.includes('m'));
  s=advance(s,1).state;
  if(i===4)s=reload(s);
 }
 assert.equal(s.place,'work');assert.equal(npcActor(s,'m').place,'work');
 assert.equal(plan(s).local.find(n=>n.id==='m').context,'place');
});
test('departing and returning reclassifies the same discovered NPC with retained money and history',()=>{
 let s=expand(game({place:'park',minute:1200,week:weekOf('rest')}));
 moveNpc(s,'n2','park');
 s=advance(run(s,{type:'encounter.start',npcId:'n2',duration:5}).state,5).state;
 const known=playerKnowledge(s,'n2'),history=structuredClone(s.encounters.history),money=npcActor(s,'n2').moneyCents;
 assert.deepEqual(known,{id:'n2',name:'Nora'});assert.ok(plan(s).lod0.includes('n2'));
 s=advance(start(s,'travel',{destination:'home'}),11).state;
 assert.equal(s.place,'home');assert.ok(plan(s).lod1.includes('n2'));
 assert.deepEqual(playerKnowledge(s,'n2'),known);assert.deepEqual(s.encounters.history,history);
 assert.equal(npcActor(s,'n2').moneyCents,money);assert.equal(npcActor(s,'n2').place,'park');
 s=reload(s);assert.ok(plan(s).lod1.includes('n2'));
 s=advance(start(s,'travel',{destination:'park'}),11).state;
 assert.equal(s.place,'park');assert.ok(plan(s).lod0.includes('n2'));
 assert.deepEqual(playerKnowledge(s,'n2'),known);assert.deepEqual(s.encounters.history,history);
 assert.equal(npcActor(s,'n2').moneyCents,money);assert.equal(npcActor(s,'n2').timeline.minute,s.timeline.minute);
});
test('remote autonomous encounter pins its participants without disclosing them and releases only at completion',()=>{
 let s=game({place:'work',minute:540,week:weekOf('work')});
 for(const id of ['m','f'])moveNpc(s,id,'park','social');
 assert.deepEqual(plan(s).lod1,['m','f']);
 s=start(run(s,{type:'npcSocial.configure',enabled:true}).state,'work',{duration:480});
 const first=advance(s,15);
 assert.equal(first.elapsed,15);assert.equal(first.state.npcSocial.active.end,565);
 assert.deepEqual(plan(first.state).lod0,['m','f']);assert.deepEqual(plan(first.state).local,[]);
 const partial=advance(reload(first.state),4);
 assert.deepEqual(plan(partial.state).lod0,['m','f']);
 const end=advance(reload(partial.state),6);
 assert.deepEqual(plan(end.state).lod1,['m','f']);
 assert.equal(end.state.npcSocial.history.minutes,10);assert.equal(end.npcReports.m.activityMinutes.conversation,6);
 assert.equal(end.state.timeline.minute,565);assert.equal(end.state.moneyCents,'45375');
});
test('local initiative remains deterministic with remote known contacts, and pending or accepted contact remains detailed',()=>{
 const initial=game({minute:1140,week:weekOf('rest')});
 moveNpc(initial,'m','home');moveNpc(initial,'f','park');
 let s=run(initial,{type:'initiative.configure',enabled:true}).state;
 assert.deepEqual(plan(s).lod1,['f']);
 const r=auto(s,60);
 assert.equal(r.code,'INVITATION_PENDING');assert.equal(r.elapsed,15);
 assert.equal(r.state.initiative.pending.npcId,'m');
 assert.deepEqual(plan(reload(r.state)).lod0,['m']);assert.equal(proposeInvitation(r.state,minuteActivities,minuteDurations),null);
 s=run(reload(r.state),{type:'initiative.respond',accept:true}).state;
 assert.equal(s.encounters.active.npcId,'m');assert.deepEqual(plan(s).lod0,['m']);
 const done=advance(s,10);
 assert.equal(done.state.encounters.history.m.minutes,10);assert.equal(done.npcReports.f.elapsed,10);
 assert.deepEqual(plan(done.state).lod1,['f']);assert.equal(npcActor(done.state,'f').place,'park');
});

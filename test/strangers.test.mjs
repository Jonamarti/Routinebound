import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor,npcWeek,neighborhoodEnabled} from '../web/application/minute-population.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcSocialSessions,npcSocialHistories} from '../web/domain/npc-social-state.mjs';
import {npcIdentity,playerKnowledge,perceivedNpcName} from '../web/domain/npc-identities.mjs';
import {playerRelationship} from '../web/application/world-relationships.mjs';
import {relationshipKey} from '../web/domain/relationships.mjs';
import {encounterAvailability} from '../web/application/minute-encounters.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const expand=s=>run(s,{type:'neighborhood.enable'}).state;
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const talk=(s,id='n1',duration=5)=>run(s,{type:'encounter.start',npcId:id,duration}).state;
const complete=(s,id,duration)=>advance(talk(s,id,duration),duration).state;
const base=(options={})=>createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week:weekOf('rest'),...options});
const moveNpc=(s,id,place,slot='rest')=>{const n=s.population.actors[id];n.place=place;n.mobility.position={node:place};n.week=weekOf(slot);n.activity=null;};
function shared(options={}){
 const s=expand(base(options));
 moveNpc(s,'n1','park');moveNpc(s,'n2','park');
 return s;
}
const edges=s=>Object.keys(s.relationships.edges).length;
test('explicit expansion preserves existing population, relationships and clock without inventing prior history',()=>{
 const s=base(),before=structuredClone(s),r=run(s,{type:'neighborhood.enable'}),next=r.state;
 assert.equal(r.elapsed,0);assert.deepEqual(r.npcReports,{});
 assert.equal(next.timeline.minute,1200);assert.equal(next.population.neighborhoodSince,1200);
 assert.deepEqual(activePopulationIds(next.population),['m','f','n1','n2']);assert.ok(neighborhoodEnabled(next.population));
 for(const id of ['m','f'])assert.deepEqual(next.population.actors[id],s.population.actors[id]);
 for(const id of ['n1','n2']){
  const n=npcActor(next,id);assert.equal(n.timeline.minute,1200);assert.equal(n.timeline.activity,null);
  assert.equal(n.place,'home');assert.deepEqual(n.week,npcWeek(id));assert.equal(playerKnowledge(next,id),null);
  assert.equal(Object.hasOwn(next.population.actors[id],'timeline'),false);
 }
 assert.equal(npcIdentity('n1').home,'b01-3');assert.equal(npcIdentity('n2').home,'b01-4');
 assert.deepEqual(next.relationships,s.relationships);assert.equal(next.encounters,undefined);
 assert.equal(next.moneyCents,s.moneyCents);assert.deepEqual(s,before);
 assert.deepEqual(loadMinuteGame(JSON.stringify(next)),next);
 reject(next,{type:'neighborhood.enable'},'NEIGHBORHOOD_ALREADY_ENABLED');
 reject(createMinuteGame({walking:true}),{type:'neighborhood.enable'},'RELATIONSHIPS_REQUIRED');
 reject(start(s,'rest'),{type:'neighborhood.enable'},'ACTIVITY_BUSY');
});
test('private homes and remote identities cannot be perceived or contacted',()=>{
 const s=expand(base({place:'home'}));
 assert.deepEqual(localNpcContacts(s).map(x=>x.id),['m']);
 reject(s,{type:'encounter.start',npcId:'n1',duration:5},'NPC_NOT_NEARBY');
 reject(base(),{type:'encounter.start',npcId:'n1',duration:5},'UNKNOWN_NPC');
 assert.equal(playerKnowledge(s,'n1'),null);assert.equal(playerRelationship(s,'n1'),null);
});
test('public perception returns visual descriptions and position, not hidden identity or private facts',()=>{
 const s=shared(),before=structuredClone(s),near=localNpcContacts(s);
 assert.deepEqual(near.map(n=>[n.id,n.name]),[['n1','Persona con chaqueta azul'],['n2','Persona con mochila verde']]);
 for(const n of near)assert.deepEqual(Object.keys(n),['id','name','position','context']);
 assert.equal(perceivedNpcName(s,'n1'),'Persona con chaqueta azul');
 assert.deepEqual(encounterAvailability(s,'n1',minuteActivities,minuteDurations),{availableMinutes:15,code:'OK'});
 assert.deepEqual(s,before);
});
test('zero-time cancellation creates neither acquaintance nor knowledge; partial conversation counts only actual minutes',()=>{
 const s=shared(),a=talk(s);
 assert.equal(playerKnowledge(a,'n1'),null);assert.equal(edges(a),4);
 const cancelled=run(a,{type:'encounter.cancel'}).state;
 assert.deepEqual(cancelled.encounters.history,{});assert.equal(edges(cancelled),4);
 const partial=advance(talk(cancelled),3).state;
 assert.equal(playerKnowledge(partial,'n1'),null);assert.equal(edges(partial),4);
 const done=run(partial,{type:'activity.cancel'}).state;
 assert.equal(done.encounters.history.n1.minutes,3);assert.equal(edges(done),6);
 assert.equal(playerKnowledge(done,'n1'),null);assert.equal(playerRelationship(done,'n1'),null);
 assert.equal(done.relationships.edges[relationshipKey('p','n1')].kind,'acquaintance');
 const next=complete(done,'n1',5);
 assert.equal(next.encounters.history.n1.minutes,8);assert.deepEqual(playerKnowledge(next,'n1'),{id:'n1',name:'Iker'});
 assert.equal(edges(next),6);
});
test('discovery thresholds reveal only the permitted facts at committed encounter boundaries',()=>{
 const s=shared(),first=complete(s,'n1',5);
 assert.deepEqual(playerKnowledge(first,'n1'),{id:'n1',name:'Iker'});
 assert.equal(perceivedNpcName(first,'n1'),'Iker');assert.ok(playerRelationship(first,'n1'));
 const a=talk(first,'n1',10),part=advance(a,9).state;
 assert.deepEqual(playerKnowledge(part,'n1'),{id:'n1',name:'Iker'});
 const second=advance(loadMinuteGame(JSON.stringify(part)),1).state;
 assert.deepEqual(playerKnowledge(second,'n1'),{id:'n1',name:'Iker',job:'Dependiente'});
 const third=complete(second,'n1',15);
 assert.deepEqual(playerKnowledge(third,'n1'),{id:'n1',name:'Iker',job:'Dependiente',interest:'Senderismo'});
 assert.equal(third.encounters.history.n1.minutes,30);assert.equal(edges(third),6);
 assert.equal(playerKnowledge(third,'n2'),null);
 for(const k of ['age','home','response','friends','parents'])assert.equal(Object.hasOwn(playerKnowledge(third,'n1'),k),false);
});
test('known and unknown identity persist separately from location, even after departure and reload',()=>{
 const s=complete(shared(),'n2',5);
 const moved=advance(start(s,'travel',{destination:'home'}),11).state;
 assert.equal(moved.place,'home');assert.equal(localNpcContacts(moved).some(n=>n.id==='n2'),false);
 assert.deepEqual(playerKnowledge(moved,'n2'),{id:'n2',name:'Nora'});assert.equal(playerKnowledge(moved,'n1'),null);
 const loaded=loadMinuteGame(JSON.stringify(moved));
 assert.deepEqual(playerKnowledge(loaded,'n2'),playerKnowledge(moved,'n2'));
 assert.deepEqual(loaded.population,moved.population);
 reject(loaded,{type:'encounter.start',npcId:'n2',duration:5},'NPC_NOT_NEARBY');
});
test('a stranger walks physically, with only visual identity while both pedestrians are nearby',()=>{
 const s=expand(base({minute:540,place:'home'}));
 s.population.actors.n1.week=weekOf('work');
 const a=start(s,'travel',{destination:'work'}),r=advance(a,4);
 assert.deepEqual(currentWalkingPosition(npcActor(r.state,'n1')),{edge:'home:work',offset:320});
 assert.equal(r.npcReports.n1.walkedMeters,320);
 const n=localNpcContacts(r.state).find(n=>n.id==='n1');
 assert.equal(n.name,'Persona con chaqueta azul');assert.equal(n.context,'street');
 reject(r.state,{type:'encounter.start',npcId:'n1',duration:5},'NPC_IN_TRANSIT');
 const end=advance(loadMinuteGame(JSON.stringify(r.state)),8);
 assert.equal(end.state.place,'work');assert.equal(npcActor(end.state,'n1').place,'work');
 assert.equal(end.npcReports.n1.walkedMeters,640);assert.equal(playerKnowledge(end.state,'n1'),null);
});
test('new acquaintances have independent directional histories and do not alter original edges',()=>{
 const s=shared(),one=complete(s,'n1',5),two=complete(one,'n2',5);
 assert.equal(edges(two),8);
 for(const [k,v] of Object.entries(s.relationships.edges))assert.deepEqual(two.relationships.edges[k],v);
 assert.equal(two.encounters.history.n1.minutes,5);assert.equal(two.encounters.history.n2.minutes,5);
 assert.ok(two.relationships.edges[relationshipKey('p','n2')].closeness>two.relationships.edges[relationshipKey('n2','p')].closeness);
 assert.equal(playerRelationship(two,'n2').category,'Contacto conocido');
 assert.equal(two.relationships.edges[relationshipKey('n1','n2')],undefined);
});
test('existing NPC pair may continue its separate meeting while Alex talks to a stranger',()=>{
 const s=shared({minute:1200});
 moveNpc(s,'m','park','social');moveNpc(s,'f','park','social');
 const enabled=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const first=auto(enabled,15).state;
 assert.equal(npcSocialSessions(first.npcSocial)[0].end,1225);
 const r=advance(talk(first,'n1',10),10);
 assert.equal(r.elapsed,10);assert.equal(npcSocialHistories(r.state.npcSocial)[0].minutes,10);
 assert.equal(r.state.encounters.history.n1.minutes,10);assert.equal(edges(r.state),8);
 assert.equal(r.npcEncountersCompleted.length,1);assert.equal(r.encounterCompleted.npcId,'n1');
 for(const id of ['m','f','n1'])assert.equal(r.npcReports[id].activityMinutes.conversation,10);
});
test('forged identities, incomplete neighborhood, pre-activation contact and missing graph edges reject on load',()=>{
 const s=shared(),done=complete(s,'n1',5);
 for(const mutate of [
  x=>delete x.population.actors.n2,
  x=>x.population.actors.fake=structuredClone(x.population.actors.n1),
  x=>x.population.neighborhoodSince=1206,
  x=>delete x.population.neighborhoodSince,
  x=>delete x.relationships,
  x=>x.encounters.history.n1.lastMinute=1204,
  x=>delete x.relationships.edges[relationshipKey('p','n1')],
  x=>x.relationships.edges[relationshipKey('n1','p')].anchorMinute=1204,
  x=>x.encounters.history.fake={sessions:1,minutes:1,lastMinute:1205}
 ]){
  const copy=structuredClone(done);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(done)),done);
});
test('large advance and one-minute saved advances preserve new neighbor contact, knowledge and exact actor states',()=>{
 const s=talk(shared(),'n1',15),whole=auto(s,60);
 let current=s,completed=[],walked=0;
 for(let i=0;i<60;i++){
  const r=auto(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  if(r.encounterCompleted)completed.push(r.encounterCompleted);
  walked+=r.npcReports.n1.walkedMeters;
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(completed,[whole.encounterCompleted]);
 assert.equal(walked,whole.npcReports.n1.walkedMeters);
 assert.deepEqual(playerKnowledge(current,'n1'),{id:'n1',name:'Iker',job:'Dependiente'});
});
test('one natural week advances four separate actors with exact player and original NPC parity',t=>{
 const initial=base({minute:0,week:undefined,place:'home',food:true});
 const baseline=auto(initial,10080),expanded=expand(initial),whole=auto(expanded,10080);
 let current=expanded;
 for(let i=0;i<7;i++)current=loadMinuteGame(JSON.stringify(auto(current,1440).state));
 assert.deepEqual(current,whole.state);
 for(const id of ['m','f'])assert.deepEqual(current.population.actors[id],baseline.state.population.actors[id]);
 assert.deepEqual(whole.receipts,baseline.receipts);assert.equal(whole.paid,1800);
 assert.equal(whole.npcReports.n1.paid,2400);assert.equal(whole.npcReports.n2.activityMinutes.study,1200);
 for(const id of ['n1','n2']){
  assert.equal(whole.npcReports[id].elapsed,10080);assert.ok(whole.npcReports[id].walkedMeters>0);
  assert.equal(playerKnowledge(current,id),null);
 }
 assert.equal(edges(current),4);assert.equal(current.moneyCents,baseline.state.moneyCents);
 t.diagnostic(JSON.stringify({actors:4,playerPaid:whole.paid,ikerPaid:whole.npcReports.n1.paid,noraStudy:whole.npcReports.n2.activityMinutes.study,ikerWalked:whole.npcReports.n1.walkedMeters,noraWalked:whole.npcReports.n2.walkedMeters,edges:edges(current)}));
});

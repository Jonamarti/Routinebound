import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../web/world.mjs';
import {districtBuildings,districtPlaces,districtPlaceCapacity,residenceForUnit,validateDistrictRoster,residentSiteOptions} from '../web/domain/district.mjs';
import {npcIdentity,generatedIds} from '../web/domain/npc-identities.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {nodePosition,planWalking,currentWalkingPosition,validateWalkingRoute} from '../web/domain/walking.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {proposeNpcEncounters} from '../web/application/npc-social.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(s,command,code)=>{const r=executeMinuteCommand(s,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
const actor=(options={})=>createMinuteGame({profile:'learning',walking:true,residenceUnit:'b02-1',workplace:'work2',...options});

test('granular district adds a physical block and workplace without rewriting the hourly world',()=>{
 assert.equal(world.places.length,5);assert.equal(world.building.units.length,20);
 assert.equal(districtPlaces.length,23);
 assert.deepEqual(districtBuildings.map(b=>[b.id,b.place,b.units.length]),[['b01','home',20],['b02','home2',20],['b03','home3',20],['b04','home4',20],['b05','home5',20],['b06','home6',20]]);
 assert.equal(new Set(districtBuildings.flatMap(b=>b.units.map(u=>u.id))).size,120);
 assert.deepEqual(residenceForUnit('b02-1'),{unit:'b02-1',building:'b02',place:'home2',capacity:2});
 assert.equal(residenceForUnit('b02-21'),null);
 assert.deepEqual(residentSiteOptions(npcIdentity('m')),{});
 assert.deepEqual(residentSiteOptions({home:'b02-1',workplace:'work2'}),{residenceUnit:'b02-1',workplace:'work2'});
});
test('district assignments accommodate a prospective roster of 25 NPCs plus Alex and reject overbooking',()=>{
 const old=['p','m','f','n1','n2',...generatedIds].map(npcIdentity);
 const proposed=Array.from({length:15},(_,i)=>({id:'future-'+i,home:i<10?'b01-'+(11+i):'b02-'+(i-9),
  job:i%2?'Estudiante':'Dependiente',...(i%2?{}:{workplace:'work2'})}));
 const summary=validateDistrictRoster([...old,...proposed]);
 assert.equal(summary.residents,26);assert.equal(summary.occupiedUnits,25);
 assert.equal(summary.residential.home,21);assert.equal(summary.residential.home2,5);
 assert.equal(summary.workplaces.work2,8);assert.ok(summary.students<=districtPlaceCapacity('school').limit);
 assert.throws(()=>validateDistrictRoster([...old,{id:'extra',home:'b01-1',job:'Estudiante'}]),{code:'DISTRICT_RESIDENCE_CAPACITY'});
 const group=(n,job)=>Array.from({length:n},(_,i)=>({id:'x'+i,home:'b02-'+(i+1),job}));
 assert.throws(()=>validateDistrictRoster(group(11,'Dependiente')),{code:'DISTRICT_WORK_CAPACITY'});
 assert.throws(()=>validateDistrictRoster(group(17,'Estudiante')),{code:'DISTRICT_STUDY_CAPACITY'});
 assert.throws(()=>validateDistrictRoster([old[0],old[0]]),{code:'DUPLICATE_DISTRICT_IDENTITY'});
 assert.throws(()=>validateDistrictRoster([{id:'x',home:'b07-1',job:'Estudiante'}]),{code:'UNKNOWN_DISTRICT_RESIDENCE'});
});
test('new pedestrian routes use real edges, preserve old distances and survive a mid-route reload',()=>{
 assert.equal(planWalking(nodePosition('home'),'work').meters,960);
 assert.equal(planWalking(nodePosition('home'),'gym').meters,1280);
 assert.equal(planWalking(nodePosition('home'),'home2').meters,1120);
 assert.equal(planWalking(nodePosition('home2'),'work2').duration,10);
 const s=createMinuteGame({profile:'basic',walking:true});
 const started=run(s,{type:'activity.start',id:'travel',destination:'home2'}).state;
 const first=run(started,{type:'advance',minutes:8});
 assert.equal(first.state.place,null);assert.deepEqual(currentWalkingPosition(first.state),{node:'school'});
 assert.ok(validateWalkingRoute(first.state.timeline.activity.route));
 const last=run(reload(first.state),{type:'advance',minutes:6});
 assert.equal(last.state.place,'home2');assert.equal(last.state.timeline.minute,14);
 assert.equal(first.travelMeters.walk+last.travelMeters.walk,1120);
 assert.deepEqual(last.state,run(started,{type:'advance',minutes:14}).state);
 reject(last.state,{type:'activity.start',id:'sleep',duration:60},'WRONG_LOCATION');
});
test('assigned actor uses its own home for sleep, meals and hygiene and receives wages only at its workplace',()=>{
 const s=actor({week:weekOf('work')});
 assert.equal(s.place,'home2');assert.deepEqual(s.mobility.position,{node:'home2'});
 const sleep=run(s,{type:'activity.start',id:'sleep',duration:60}).state;
 assert.equal(sleep.timeline.activity.id,'sleep');
 assert.equal(run(s,{type:'activity.start',id:'eat'}).state.timeline.activity.id,'eat');
 assert.equal(run(s,{type:'activity.start',id:'hygiene'}).state.timeline.activity.id,'hygiene');
 reject(s,{type:'activity.start',id:'work'},'WRONG_LOCATION');
 reject(actor({place:'home'}),{type:'activity.start',id:'sleep'},'WRONG_LOCATION');
 reject(actor({place:'work'}),{type:'activity.start',id:'work'},'WRONG_LOCATION');
 const worked=auto(s,60);
 assert.equal(worked.state.place,'work2');assert.equal(worked.paid,50);
 assert.equal(worked.travelMeters.walk,800);assert.equal(worked.state.moneyCents,'45750');
 const toSleep={...worked.state,week:weekOf('sleep')};
 const returned=auto(reload(toSleep),60);
 assert.equal(returned.state.place,'home2');assert.equal(returned.activityMinutes.sleep,50);
 assert.equal(returned.travelMeters.walk,800);assert.equal(returned.paid,0);
});
test('protected departure accounts for the assigned workplace and exact walk duration',()=>{
 const week=weekOf('rest');for(const day of week)day[10]='work';
 const s=actor({minute:550,week});
 const r=auto(s,50);
 assert.equal(r.state.timeline.minute,600);assert.equal(r.state.place,'work2');
 assert.equal(r.activityMinutes.rest,40);assert.equal(r.activityMinutes.travel,10);
 assert.equal(r.paid,0);
 const worked=auto(reload(r.state),15);
 assert.equal(worked.paid,15);assert.equal(worked.state.moneyCents,'45225');
});
test('invalid saved site assignments and changes to an existing identity are rejected',()=>{
 const s=actor();assert.deepEqual(reload(s),s);
 for(const edit of [x=>x.residenceUnit='b02-99',x=>x.workplace='park',x=>x.mobility=null]){
  const x=structuredClone(s);edit(x);assert.throws(()=>reload(x));
 }
 assert.throws(()=>actor({food:true}));
 const existing=createMinuteGame({walking:true,population:true});
 const forged=structuredClone(existing);forged.population.actors.m.residenceUnit='b02-1';
 assert.throws(()=>reload(forged),{code:'INVALID_NPC_SITES'});
 assert.deepEqual(reload(existing),existing);
});
test('visiting a residential entrance never exposes or pairs unrelated private residents',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'home2',minute:1200,week:weekOf('rest')});
 for(const id of ['m','f']){
  const a=s.population.actors[id];a.place='home2';a.mobility.position={node:'home2'};a.week=weekOf('rest');
 }
 assert.deepEqual(localNpcContacts(s),[]);
 reject(s,{type:'encounter.start',npcId:'m',duration:5},'NPC_NOT_NEARBY');
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 s.timeline.minute=1215;
 assert.deepEqual(proposeNpcEncounters(s,minuteActivities,minuteDurations),[]);
 assert.deepEqual(reload(s),s);
});

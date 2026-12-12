import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../web/world.mjs';
import {districtBuildings,districtPlaces,studyPlaceCapacity,workplaceCapacity,residenceForUnit,validateDistrictRoster,residentSiteOptions} from '../web/domain/district.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {activePopulationIds,npcWeek} from '../web/application/minute-population.mjs';
import {studentShift,studentEmploymentWeek,validateScheduledWorkCapacity} from '../web/domain/student-employment.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {nodePosition,planWalking,currentWalkingPosition} from '../web/domain/walking.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {proposeNpcEncounters} from '../web/application/npc-social.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
const actor=(options={})=>createMinuteGame({profile:'learning',walking:true,residenceUnit:'b03-1',studyPlace:'school2',workplace:'work3',...options});
const proposed=()=>Array.from({length:25},(_,i)=>{
 const site=Math.floor(i/2)%2===0?'work3':'work4';
 return {id:'future-'+i,home:i<10?'b02-'+(11+i):'b03-'+(i-9),
  job:i%2?'Estudiante':'Dependiente',
  ...(i%2?{studyPlace:'school2',partTimeWorkplace:site}:{workplace:site})};
});
test('district adds 20 homes, 20 work posts and 16 study seats without changing the hourly map',()=>{
 assert.equal(world.places.length,5);assert.equal(districtPlaces.length,22);
 assert.equal(districtBuildings.reduce((n,b)=>n+b.units.length,0),120);
 assert.deepEqual(residenceForUnit('b03-20'),{unit:'b03-20',building:'b03',place:'home3',capacity:2});
 assert.equal(residenceForUnit('b03-21'),null);
 assert.equal(['work','work2','work3','work4'].reduce((n,id)=>n+workplaceCapacity(id),0),40);
 assert.equal(studyPlaceCapacity('school')+studyPlaceCapacity('school2'),32);
 assert.equal(studyPlaceCapacity('work3'),0);assert.equal(workplaceCapacity('school2'),0);
 assert.deepEqual(residentSiteOptions({home:'b03-1',studyPlace:'school2',workplace:'work3'}),
  {residenceUnit:'b03-1',studyPlace:'school2',workplace:'work3'});
});
test('prospective 51-person roster fits separate homes, workplaces and study sites while preserving existing assignments',()=>{
 const s=benchmarkWorld({npcs:25,studentJobs:true});
 const existing=['p',...activePopulationIds(s.population)].map(npcIdentity);
 const next=proposed(),roster=validateDistrictRoster([...existing,...next]);
 assert.deepEqual(roster,{residents:51,occupiedUnits:50,residential:{home:16,home2:20,home3:15},
  workplaces:{work:8,work2:5,work3:7,work4:6},students:25,studySites:{school:13,school2:12}});
 assert.deepEqual(validateDistrictRoster(existing),{residents:26,occupiedUnits:25,residential:{home:16,home2:10},workplaces:{work:8,work2:5},students:13});
 const additional=Array.from({length:17},(_,i)=>({id:'extra-'+i,home:'b03-'+(i+1),job:'Estudiante',studyPlace:'school2'}));
 assert.throws(()=>validateDistrictRoster(additional),{code:'DISTRICT_STUDY_CAPACITY'});
 assert.throws(()=>validateDistrictRoster([{...additional[0],studyPlace:'park'}]),{code:'UNKNOWN_DISTRICT_STUDY_PLACE'});
 assert.throws(()=>validateDistrictRoster([{...additional[0],partTimeWorkplace:'school2'}]),{code:'UNKNOWN_DISTRICT_WORKPLACE'});
 const workers=Array.from({length:11},(_,i)=>({id:'worker-'+i,home:'b03-'+(i+1),job:'Dependiente',workplace:'work4'}));
 assert.throws(()=>validateDistrictRoster(workers),{code:'DISTRICT_WORK_CAPACITY'});
});
test('future students can use explicit part-time workplaces without changing old shifts or exceeding hourly capacity',()=>{
 const s=benchmarkWorld({npcs:25,studentJobs:true}),actors={...s.population.actors};
 const oldPeak=validateScheduledWorkCapacity(s.population.actors);
 assert.deepEqual(oldPeak,{work:9,work2:10});
 for(const n of proposed()){
  const student=n.job==='Estudiante',base=npcWeek(student?'f':'n1');
  const shift=studentShift(n);
  const week=student?studentEmploymentWeek(base,n):base;
  actors[n.id]={week,workplace:student?shift.workplace:n.workplace};
  if(student){
   assert.deepEqual(shift,{workplace:n.partTimeWorkplace,startHour:18,endHour:22});
   assert.equal(week.flat().filter(x=>x==='work').length,20);
   assert.equal(week.flat().filter(x=>x==='study').length,20);
   assert.deepEqual(week.slice(5),base.slice(5));
   for(const action of ['sleep','eat','hygiene'])assert.equal(week.flat().filter(x=>x===action).length,base.flat().filter(x=>x===action).length);
  }
 }
 assert.deepEqual(validateScheduledWorkCapacity(actors),{work:9,work2:10,work3:7,work4:6});
 const extra=Object.fromEntries(Array.from({length:11},(_,i)=>['x'+i,{workplace:'work3',week:weekOf('work')}]));
 assert.throws(()=>validateScheduledWorkCapacity(extra),{code:'DISTRICT_SHIFT_CAPACITY'});
 assert.deepEqual(studentShift(npcIdentity('f')),{workplace:'work',startHour:18,endHour:22});
 assert.deepEqual(studentShift(npcIdentity('g2-6')),{workplace:'work2',startHour:16,endHour:20});
});
test('new destinations are connected by canonical routes and previous journeys remain unchanged',()=>{
 assert.equal(planWalking(nodePosition('home'),'work').meters,960);
 assert.equal(planWalking(nodePosition('home2'),'work2').meters,800);
 assert.equal(planWalking(nodePosition('home'),'home3').meters,1200);
 assert.equal(planWalking(nodePosition('home3'),'work3').duration,12);
 assert.equal(planWalking(nodePosition('home3'),'work4').duration,13);
 assert.equal(planWalking(nodePosition('home3'),'school2').duration,15);
 const s=createMinuteGame({walking:true});
 const start=run(s,{type:'activity.start',id:'travel',destination:'home3'}).state;
 const first=run(start,{type:'advance',minutes:8});
 assert.deepEqual(currentWalkingPosition(first.state),{node:'school'});assert.equal(first.state.place,null);
 const last=run(reload(first.state),{type:'advance',minutes:7});
 assert.equal(last.state.place,'home3');
 assert.equal(first.travelMeters.walk+last.travelMeters.walk,1200);
 assert.deepEqual(last.state,run(start,{type:'advance',minutes:15}).state);
});
test('assigned study site requires physical presence and the routine reaches it without creating extra time or wages',()=>{
 const s=actor({week:weekOf('study')});
 assert.equal(s.place,'home3');assert.equal(s.studyPlace,'school2');
 reject(s,{type:'activity.start',id:'study',duration:30},'WRONG_LOCATION');
 reject(actor({place:'school'}),{type:'activity.start',id:'study',duration:30},'WRONG_LOCATION');
 assert.equal(run(actor({place:'school2'}),{type:'activity.start',id:'study',duration:30}).state.timeline.activity.id,'study');
 const r=auto(s,60);
 assert.equal(r.state.place,'school2');assert.equal(r.state.timeline.minute,60);
 assert.equal(r.activityMinutes.travel,15);assert.equal(r.activityMinutes.study,45);
 assert.equal(r.travelMeters.walk,1200);assert.equal(r.paid,0);
 assert.equal(r.state.moneyCents,s.moneyCents);assert.deepEqual(reload(r.state),r.state);
 const week=weekOf('rest');for(const day of week)day[18]='work';
 const before=actor({place:'school2',workplace:'work4',minute:17*60,week});
 const arrived=auto(before,60);
 assert.equal(arrived.state.place,'work4');assert.equal(arrived.activityMinutes.travel,14);
 assert.equal(arrived.activityMinutes.rest,46);assert.equal(arrived.paid,0);
 assert.equal(auto(reload(arrived.state),15).paid,15);
});
test('saved study site is validated and cannot be forged on a previously assigned NPC',()=>{
 const s=actor();assert.deepEqual(reload(s),s);
 for(const edit of [x=>x.studyPlace='work3',x=>x.studyPlace='school5',x=>x.studyPlace=null,x=>x.mobility=null]){
  const copy=structuredClone(s);edit(copy);assert.throws(()=>reload(copy));
 }
 assert.throws(()=>actor({food:true}));
 const existing=benchmarkWorld({npcs:25,studentJobs:true}),forged=structuredClone(existing);
 forged.population.actors.f.studyPlace='school2';
 assert.throws(()=>reload(forged),{code:'INVALID_NPC_SITES'});
 assert.deepEqual(reload(existing),existing);
});
test('third residential block is private by dwelling, including during autonomous social matching',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'home3',minute:1200,week:weekOf('rest')});
 for(const id of ['m','f']){
  const a=s.population.actors[id];a.place='home3';a.mobility.position={node:'home3'};a.week=weekOf('rest');
 }
 assert.deepEqual(localNpcContacts(s),[]);
 reject(s,{type:'encounter.start',npcId:'m',duration:5},'NPC_NOT_NEARBY');
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;s.timeline.minute=1215;
 assert.deepEqual(proposeNpcEncounters(s,minuteActivities,minuteDurations),[]);
 assert.deepEqual(reload(s),s);
});

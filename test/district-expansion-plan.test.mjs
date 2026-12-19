import test from 'node:test';
import assert from 'node:assert/strict';
import {world} from '../web/world.mjs';
import {districtBuildings,districtPlaces,districtWalkingEdges,districtPlaceCapacity,workplaceCapacity,studyPlaceCapacity,socialPlaceCapacity,trainingPlaceCapacity,residenceForUnit,residentSiteOptions,requiredActivityPlace,activityAllowedAtPlace,validateDistrictRoster} from '../web/domain/district.mjs';
import {prospectiveDistrictResidents,prospectiveDistrictWeek} from '../web/domain/district-expansion-plan.mjs';
import {studentShift,studentEmploymentWeek,validateScheduledWorkCapacity} from '../web/domain/student-employment.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {nodePosition,planWalking,currentWalkingPosition,validateWalkingRoute,walkingGraph} from '../web/domain/walking.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {proposeNpcEncounters} from '../web/application/npc-social.mjs';
import {captureDistrictOccupancy,createOccupancyAccumulator} from '../scripts/occupancy-minute.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};
const reload=s=>loadMinuteGame(JSON.stringify(s));
const count=(week,id)=>week.flat().filter(x=>x===id).length;
const planned=n=>{const base=prospectiveDistrictWeek(n);return studentShift(n)?studentEmploymentWeek(base,n):base;};
const actor=n=>createMinuteGame({profile:'learning',walking:true,week:planned(n),...residentSiteOptions(n),...(studentShift(n)?{workplace:studentShift(n).workplace}:{})});
test('district expansion provides 120 dwellings, 80 work posts, 64 study seats and two separate leisure venues of each kind',()=>{
 assert.equal(world.places.length,5);assert.equal(world.building.units.length,20);
 assert.equal(districtPlaces.length,23);assert.equal(districtBuildings.length,6);
 assert.equal(new Set(districtPlaces.map(p=>p.id)).size,23);
 assert.equal(new Set(districtBuildings.flatMap(b=>b.units.map(u=>u.id))).size,120);
 for(let i=4;i<=6;i++)assert.deepEqual(residenceForUnit('b0'+i+'-20'),{unit:'b0'+i+'-20',building:'b0'+i,place:'home'+i,capacity:2});
 assert.equal(residenceForUnit('b07-1'),null);
 for(const [fn,total] of [[workplaceCapacity,80],[studyPlaceCapacity,64],[socialPlaceCapacity,80],[trainingPlaceCapacity,60]])
  assert.equal(districtPlaces.reduce((n,p)=>n+fn(p.id),0),total);
 assert.equal(districtPlaceCapacity('park2').limit,40);assert.equal(districtPlaceCapacity('gym2').limit,30);
 assert.equal(workplaceCapacity('gym2'),0);assert.equal(trainingPlaceCapacity('work5'),0);
 assert.equal(studyPlaceCapacity('school5'),0);
});
test('new district branches preserve every old route and permit physical movement and mid-route saves',()=>{
 const old=['home','work','park','gym','school','home2','work2','home3','work3','work4','school2'];
 const legacyEdges=walkingGraph.edges.filter(e=>old.includes(e.a)&&old.includes(e.b));
 for(const from of old)for(const to of old){
  const route=planWalking(nodePosition(from),to);
  assert(route.segments.every(s=>legacyEdges.some(e=>e.id===s.edge)));
  assert.equal(route.meters,planWalking(nodePosition(to),from).meters);
 }
 assert.equal(districtWalkingEdges.length,18);
 assert.deepEqual(districtWalkingEdges.filter(e=>e.includes('food-bank')),[['school','food-bank',240]]);
 assert.equal(planWalking(nodePosition('home'),'home4').meters,1600);
 assert.equal(planWalking(nodePosition('home4'),'work5').duration,3);
 assert.equal(planWalking(nodePosition('home5'),'gym2').duration,5);
 assert.equal(planWalking(nodePosition('home6'),'work5').duration,30);
 const s=createMinuteGame({walking:true});
 const started=run(s,{type:'activity.start',id:'travel',destination:'home4'}).state;
 const first=run(started,{type:'advance',minutes:15});
 assert.equal(first.state.place,null);assert.deepEqual(currentWalkingPosition(first.state),{node:'home3'});
 assert(validateWalkingRoute(first.state.timeline.activity.route));
 const last=run(reload(first.state),{type:'advance',minutes:5});
 assert.equal(last.state.place,'home4');assert.equal(last.state.timeline.minute,20);
 assert.equal(first.travelMeters.walk+last.travelMeters.walk,1600);
 assert.deepEqual(last.state,run(started,{type:'advance',minutes:20}).state);
});
test('prospective 101-person roster preserves the 50 current identities and leaves 20 spare dwellings',()=>{
 const s=benchmarkWorld({npcs:50,studentJobs:true}),old=['p',...activePopulationIds(s.population)].map(npcIdentity);
 const before=structuredClone(old),next=prospectiveDistrictResidents;
 assert.equal(next.length,50);assert.equal(new Set(next.map(n=>n.home)).size,50);
 assert(next.every(n=>Object.isFrozen(n)&&!Object.hasOwn(s.population.actors,n.id)));
 for(const row of next)for(const [key,value] of Object.entries(row))assert.equal(npcIdentity(row.id)[key],value);
 assert.deepEqual(validateDistrictRoster([...old,...next]),{residents:101,occupiedUnits:100,
  residential:{home:21,home2:20,home3:20,home4:14,home5:13,home6:13},
  workplaces:{work:8,work2:5,work3:7,work4:6,work5:7,work6:6,work7:6,work8:6},
  students:50,studySites:{school:13,school2:12,school3:13,school4:12}});
 assert.deepEqual(old,before);
 const extras=Array.from({length:17},(_,i)=>({id:'extra-'+i,home:'b06-'+(i+1),job:'Estudiante',studyPlace:'school4'}));
 assert.throws(()=>validateDistrictRoster(extras),{code:'DISTRICT_STUDY_CAPACITY'});
 assert.throws(()=>validateDistrictRoster([{...next[0],trainingPlace:'park2'}]),{code:'UNKNOWN_DISTRICT_TRAINING_PLACE'});
 assert.throws(()=>validateDistrictRoster([{...next[0],socialPlace:'gym2'}]),{code:'UNKNOWN_DISTRICT_SOCIAL_PLACE'});
});
test('staggered prospective schedules preserve 40-hour work and 20-hour study plus 20-hour employment without overbooking',()=>{
 const s=benchmarkWorld({npcs:50,studentJobs:true}),actors={...s.population.actors};
 const starts={work:new Set(),study:new Set(),partTime:new Set(),training:new Set()};
 for(const n of prospectiveDistrictResidents){
  const base=prospectiveDistrictWeek(n),week=planned(n),shift=studentShift(n);
  actors[n.id]={week,workplace:shift?.workplace??n.workplace};
  assert.equal(count(week,'work'),shift?20:40);
  assert.equal(count(week,'study'),shift?20:0);
  for(const id of ['sleep','eat','hygiene'])assert.equal(count(week,id),count(base,id));
  assert.deepEqual(week.slice(5),base.slice(5));
  assert.equal(count(week,'train'),1);
  assert.notEqual(prospectiveDistrictWeek(n)[0],base[0]);
  for(let d=0;d<7;d++){
   assert(week[d].filter(x=>x==='sleep').length>=6);
   assert.equal(week[d].filter(x=>x==='eat').length,3);
   assert.equal(week[d].filter(x=>x==='hygiene').length,1);
   if(d>=5&&week[d].includes('train'))starts.training.add(week[d].indexOf('train'));
  }
  if(shift){starts.study.add(n.studyStartHour);starts.partTime.add(shift.startHour);}
  else starts.work.add(n.workStartHour);
 }
 assert.deepEqual([...starts.work].sort((a,b)=>a-b),[8,9,10]);
 assert.deepEqual([...starts.study].sort((a,b)=>a-b),[9,10,11]);
 assert.deepEqual([...starts.partTime].sort((a,b)=>a-b),[16,17,18]);
 assert.deepEqual([...starts.training].sort((a,b)=>a-b),[10,11,12]);
 assert.deepEqual(validateScheduledWorkCapacity(actors),{work:9,work2:10,work3:7,work4:6,work5:7,work6:6,work7:6,work8:6});
 assert.throws(()=>studentShift({...prospectiveDistrictResidents[1],partTimeStartHour:19}),{code:'INVALID_STUDENT_SHIFT'});
});
test('all 50 prospective templates run through the real individual engine for a week with actual wages and study',t=>{
 // A feasibility run of independent actors, not a joined 100-NPC world.
 let paid=0,study=0,walked=0,minBalance=Infinity,minHealth=Infinity;
 for(const n of prospectiveDistrictResidents){
  let s=actor(n);s=run(s,{type:'hydration.configure',enabled:true}).state;
  const r=benchmarkAdvance(s,10080),isStudent=n.job==='Estudiante';
  assert.equal(r.paid,isStudent?1200:2400,n.id+' actual paid minutes');
  assert.equal(r.activityMinutes.study??0,isStudent?1200:0,n.id+' actual study minutes');
  assert.equal(r.state.timeline.minute,10080);assert.deepEqual(reload(r.state),r.state);
  const wage=r.receipts.filter(e=>e.reason==='activity.income').reduce((a,e)=>a+BigInt(e.deltaCents),0n);
  assert.equal(wage,BigInt(r.paid)*15n);
  assert(BigInt(r.state.moneyCents)>=0n,n.id+' balance');assert(r.state.needs.health>0,n.id+' health');
  paid+=r.paid;study+=r.activityMinutes.study??0;walked+=r.travelMeters.walk;
  minBalance=Math.min(minBalance,Number(r.state.moneyCents));minHealth=Math.min(minHealth,r.state.needs.health);
 }
 assert.equal(paid,90000);assert.equal(study,30000);
 t.diagnostic('PROSPECTIVE_FEASIBILITY '+JSON.stringify({actors:50,actorMinutes:504000,paid,study,walked,minBalanceCents:minBalance,minHealth}));
});
test('public alternate leisure venues permit real activity, while assigned schedules require their own physical sites',()=>{
 for(const [id,place,original] of [['social','park2','park'],['train','gym2','gym']]){
  const n=prospectiveDistrictResidents[10],s=actor(n);
  const assigned=createMinuteGame({profile:'learning',walking:true,...residentSiteOptions(n),place:original,week:weekOf(id)});
  reject(assigned,{type:'activity.start',id,duration:15},'WRONG_LOCATION');
  assert.equal(requiredActivityPlace(s,id,minuteActivities[id]),place);
  assert(!activityAllowedAtPlace(assigned,id,minuteActivities[id]));
  const moved=run(assigned,{type:'routine.advance',minutes:60});
  assert.equal(moved.state.place,place);assert(moved.activityMinutes.travel>0);assert(moved.activityMinutes[id]>0);
  const player=createMinuteGame({profile:'learning',walking:true,population:true,place,week:weekOf('rest')});
  const started=run(player,{type:'activity.start',id,duration:15}).state;
  assert.equal(started.timeline.activity.id,id);assert.deepEqual(reload(started),started);
  assert.equal(run(started,{type:'advance',minutes:15}).elapsed,15);
  assert.equal(requiredActivityPlace(player,id,minuteActivities[id]),original);
  const forged=structuredClone(started);forged.place='work';forged.mobility.position={node:'work'};
  assert.throws(()=>reload(forged),{code:'WRONG_LOCATION'});
 }
 for(const opts of [{trainingPlace:'park2'},{socialPlace:'gym2'},{socialPlace:'park2',food:true}])
  assert.throws(()=>createMinuteGame({walking:true,...opts}),{code:'INVALID_ACTOR_SITES'});
 const s=benchmarkWorld({npcs:50,studentJobs:true}),forged=structuredClone(s);
 forged.population.actors.m.trainingPlace='gym2';
 assert.throws(()=>reload(forged),{code:'INVALID_NPC_SITES'});
});
test('new residential entrances remain private and cannot fabricate encounters between old identities',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'home6',minute:1200,week:weekOf('rest')});
 for(const id of ['m','f']){
  const a=s.population.actors[id];a.place='home6';a.mobility.position={node:'home6'};a.week=weekOf('rest');
 }
 assert.deepEqual(localNpcContacts(s),[]);
 reject(s,{type:'encounter.start',npcId:'m',duration:5},'NPC_NOT_NEARBY');
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;s.timeline.minute=1215;
 assert.deepEqual(proposeNpcEncounters(s,minuteActivities,minuteDurations),[]);
 assert.deepEqual(reload(s),s);
});
test('occupancy instrumentation uses active training in the second dojo and physical presence in the second park',()=>{
 const acc=createOccupancyAccumulator();
 const atGym=createMinuteGame({walking:true,place:'gym2',minute:1});
 const train=run(atGym,{type:'activity.start',id:'train',duration:15}).state;
 const first=captureDistrictOccupancy(train);acc.observe(first);
 assert.equal(first.byPlace.gym2.train,1);assert.equal(first.byPlace.gym2.present,1);
 const atPark=createMinuteGame({walking:true,place:'park2',minute:6});
 acc.observe(captureDistrictOccupancy(atPark));
 const stats=acc.summary(),gym=stats.venues.find(v=>v.id==='gym2'),park=stats.venues.find(v=>v.id==='park2');
 assert.equal(gym.capacityMetric,'train');assert.equal(gym.peakUse.count,1);
 assert.equal(park.capacityMetric,'present');assert.equal(park.peakUse.count,1);
});

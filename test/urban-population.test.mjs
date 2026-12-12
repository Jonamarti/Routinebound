import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,urbanPopulationEnabled,npcActor,npcWeek,npcActivationMinute} from '../web/application/minute-population.mjs';
import {urbanResidentIds,npcIdentity,playerKnowledge} from '../web/domain/npc-identities.mjs';
import {prospectiveDistrictResidents,prospectiveDistrictWeek} from '../web/domain/district-expansion-plan.mjs';
import {actorHomePlace,residentSiteOptions,validateDistrictRoster} from '../web/domain/district.mjs';
import {studentShift,studentEmploymentWeek,validateScheduledWorkCapacity} from '../web/domain/student-employment.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcSocialSessions,npcSocialHistories} from '../web/domain/npc-social-state.mjs';
import {benchmarkWorld,benchmarkAdvance,benchmarkIntegrated} from '../scripts/benchmark-minute.mjs';
import {runMinuteSoak,verifySoakParity} from '../scripts/soak-minute.mjs';
import {auditDistrictOccupancy} from '../scripts/occupancy-minute.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);assert.equal(r.elapsed,0);};
const reload=s=>loadMinuteGame(JSON.stringify(s));
const expand=s=>run(s,{type:'neighborhood.expandUrban'}).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const full=(social=false)=>benchmarkWorld({npcs:100,studentJobs:true,social});
function game(options={}){
 let s=createMinuteGame({profile:'learning',walking:true,population:true,week:weekOf('rest'),...options});
 for(const type of ['neighborhood.enable','neighborhood.generate','neighborhood.expandDistrict','studentEmployment.enable','neighborhood.expandCity','neighborhood.expandUrban'])s=run(s,{type}).state;
 return s;
}
function moveWorker(s,id,place,slot='rest'){
 const a=s.population.actors[id];a.place=place;a.mobility.position={node:place};a.week=weekOf(slot);
}
test('fourth cohort registers the exact 50 prospective assignments without changing the prior population',()=>{
 const s=full(),ids=activePopulationIds(s.population),old=benchmarkWorld({npcs:50,studentJobs:true});
 assert.equal(ids.length,100);assert.equal(new Set(ids).size,100);assert.equal(urbanResidentIds.length,50);
 assert.deepEqual(ids.slice(50),urbanResidentIds);assert.deepEqual(ids.slice(0,50),activePopulationIds(old.population));
 assert.equal(new Set(urbanResidentIds.map(id=>npcIdentity(id).appearance)).size,50);
 assert.deepEqual(validateDistrictRoster(['p',...ids].map(npcIdentity)),{residents:101,occupiedUnits:100,
  residential:{home:21,home2:20,home3:20,home4:14,home5:13,home6:13},
  workplaces:{work:8,work2:5,work3:7,work4:6,work5:7,work6:6,work7:6,work8:6},
  students:50,studySites:{school:13,school2:12,school3:13,school4:12}});
 assert.deepEqual(validateScheduledWorkCapacity(s.population.actors),{work:9,work2:10,work3:7,work4:6,work5:7,work6:6,work7:6,work8:6});
 for(const n of prospectiveDistrictResidents){
  const identity=npcIdentity(n.id),a=npcActor(s,n.id),shift=studentShift(identity),sites=residentSiteOptions(identity);
  assert(Object.isFrozen(identity));assert.equal(typeof identity.name,'string');assert.equal(typeof identity.appearance,'string');
  for(const [key,value] of Object.entries(n))assert.equal(identity[key],value);
  for(const key of ['residenceUnit','studyPlace','socialPlace','trainingPlace'])assert.equal(a[key],sites[key]);
  assert.equal(a.workplace,shift?.workplace??sites.workplace);
  assert.equal(a.place,actorHomePlace(a));assert.deepEqual(a.mobility.position,{node:a.place});
  const base=npcWeek(n.id);assert.deepEqual(base,prospectiveDistrictWeek(n));
  assert.deepEqual(a.week,shift?studentEmploymentWeek(base,identity):base);
  assert.equal(playerKnowledge(s,n.id),null);
 }
 for(const id of activePopulationIds(old.population))assert.deepEqual(s.population.actors[id],old.population.actors[id]);
 assert.equal(npcIdentity('g4-51'),null);
});
test('100-NPC activation preserves existing actor history and time and never backdates wages or contacts',()=>{
 let old=benchmarkAdvance(benchmarkWorld({npcs:50,studentJobs:true,social:true}),2057).state;
 if(old.timeline.activity)old=run(old,{type:'activity.cancel'}).state;
 const snapshot=structuredClone(old),r=run(old,{type:'neighborhood.expandUrban'}),s=r.state;
 assert.equal(r.elapsed,0);assert.deepEqual(r.receipts,[]);assert.deepEqual(r.npcReports,{});
 assert.equal(s.timeline.minute,2057);assert.equal(s.population.urbanSince,2057);assert.equal(s.population.version,5);
 assert.equal(s.population.citySince,old.population.citySince);assert(urbanPopulationEnabled(s.population));
 assert.equal(s.moneyCents,old.moneyCents);assert.deepEqual(s.relationships,old.relationships);assert.deepEqual(s.npcSocial,old.npcSocial);
 for(const id of activePopulationIds(old.population))assert.deepEqual(s.population.actors[id],old.population.actors[id]);
 for(const id of urbanResidentIds){
  assert.equal(npcActivationMinute(s.population,id),2057);
  const a=npcActor(s,id);assert.equal(a.timeline.minute,2057);assert.equal(a.timeline.activity,null);
  assert.equal(a.servedSlot,null);assert.equal(playerKnowledge(s,id),null);
 }
 assert.deepEqual(reload(old),old);assert.deepEqual(reload(s),s);assert.deepEqual(expand(old),s);assert.deepEqual(old,snapshot);
 reject(s,{type:'neighborhood.expandUrban'},'URBAN_POPULATION_ALREADY_ENABLED');
});
test('urban expansion requires an active 50-person district and an idle player',()=>{
 reject(benchmarkWorld({npcs:25,studentJobs:true}),{type:'neighborhood.expandUrban'},'CITY_POPULATION_REQUIRED');
 const busy=run(benchmarkWorld({npcs:50,studentJobs:true}),{type:'activity.start',id:'rest',duration:30}).state;
 reject(busy,{type:'neighborhood.expandUrban'},'ACTIVITY_BUSY');
 assert.throws(()=>benchmarkWorld({npcs:100}));
});
test('population version five rejects incomplete cohorts, substituted sites, forged student schedules and invalid activation floors',()=>{
 const s=game({minute:617});
 for(const edit of [
  x=>delete x.population.actors['g4-50'],
  x=>delete x.population.actors['g3-1'],
  x=>x.population.actors['g4-51']=structuredClone(x.population.actors['g4-1']),
  x=>x.population.version=4,
  x=>x.population.urbanSince=618,
  x=>x.population.urbanSince=616,
  x=>delete x.population.studentEmploymentSince,
  x=>x.population.actors['g4-12'].residenceUnit='b04-20',
  x=>x.population.actors['g4-12'].studyPlace='school4',
  x=>x.population.actors['g4-12'].workplace='work8',
  x=>x.population.actors['g4-12'].socialPlace='park',
  x=>x.population.actors['g4-12'].trainingPlace='gym',
  x=>x.population.actors['g4-12'].week[0][16]='rest',
  x=>x.population.actors['g4-1'].activity={id:'rest',start:616,end:627,practicePercent:0}
 ]){
  const copy=structuredClone(s);edit(copy);assert.throws(()=>reload(copy));
 }
 assert.deepEqual(reload(s),s);
});
test('a new student reaches the third school and fifth workplace at the staggered hours with exact wages',()=>{
 const id='g4-2',s=full();
 assert.equal(npcActor(s,id).studyPlace,'school3');assert.equal(npcActor(s,id).workplace,'work5');
 const before=benchmarkAdvance(s,540).state;assert.equal(npcActor(before,id).place,'school3');
 const studied=benchmarkAdvance(reload(before),240);
 assert.equal(studied.npcReports[id].activityMinutes.study,240);assert.equal(studied.npcReports[id].paid,0);
 const atWork=benchmarkAdvance(studied.state,180).state;
 assert.equal(npcActor(atWork,id).timeline.minute,960);assert.equal(npcActor(atWork,id).place,'work5');
 const worked=benchmarkAdvance(reload(atWork),240);
 assert.equal(worked.npcReports[id].paid,240);assert.equal(worked.npcReports[id].activityMinutes.work,240);
 const wages=worked.npcReports[id].receipts.filter(e=>e.reason==='activity.income').reduce((n,e)=>n+BigInt(e.deltaCents),0n);
 assert.equal(wages,3600n);
 const home=benchmarkAdvance(worked.state,240).state;
 assert.equal(npcActor(home,id).place,'home');assert.deepEqual(reload(home),home);
 assert.deepEqual(home,benchmarkAdvance(s,1440).state);
});
test('new residents are private at home and become known only through real public conversation',()=>{
 let s=game({minute:1200,place:'home4'}),id='g4-11';
 assert.deepEqual(localNpcContacts(s),[]);
 reject(s,{type:'encounter.start',npcId:id,duration:5},'NPC_NOT_NEARBY');
 s.place='park2';s.mobility.position={node:'park2'};moveWorker(s,id,'park2');
 assert.equal(localNpcContacts(s).find(n=>n.id===id).name,npcIdentity(id).appearance);assert.equal(playerKnowledge(s,id),null);
 const active=run(s,{type:'encounter.start',npcId:id,duration:5}).state;
 const done=run(reload(active),{type:'advance',minutes:5}).state;
 assert.deepEqual(playerKnowledge(done,id),{id,name:npcIdentity(id).name});
 assert.equal(done.encounters.history[id].minutes,5);assert.deepEqual(reload(done),done);
 const forged=structuredClone(done);forged.population.urbanSince=1201;assert.throws(()=>reload(forged));
});
test('autonomous encounter across old and new cohorts is co-located and respects the activation floor',()=>{
 let s=game({minute:1200,place:'work'});
 for(const id of activePopulationIds(s.population)){
  if(!studentShift(npcIdentity(id)))moveWorker(s,id,actorHomePlace(npcActor(s,id)));
 }
 moveWorker(s,'g3-11','park','rest');moveWorker(s,'g4-1','park','social');
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const r=auto(s,15),pair=npcSocialSessions(r.state.npcSocial).find(a=>a.participants.includes('g4-1'));
 assert(pair);assert.deepEqual(pair.participants,['g3-11','g4-1']);assert.equal(pair.place,'park');
 const end=auto(reload(r.state),pair.end-pair.start);
 const h=npcSocialHistories(end.state.npcSocial).find(h=>h.participants.includes('g4-1'));
 assert(h);assert.equal(h.minutes,pair.end-pair.start);assert.equal(end.npcReports['g4-1'].activityMinutes.conversation,h.minutes);
 assert.equal(playerKnowledge(end.state,'g4-1'),null);assert.deepEqual(reload(end.state),end.state);
 const forged=structuredClone(end.state);forged.population.urbanSince=pair.start+1;assert.throws(()=>reload(forged));
});
test('101 real actors conserve time, money and integrated replay and supply actual occupancy samples',()=>{
 const s=full(true),r=benchmarkAdvance(s,1440);
 assert.equal(Object.keys(r.npcReports).length,100);
 for(const id of activePopulationIds(s.population)){
  const p=r.npcReports[id];assert.equal(p.elapsed,1440);assert.equal(npcActor(r.state,id).timeline.minute,1440);
  assert.equal(Object.values(p.activityMinutes).reduce((a,b)=>a+b,0),1440);
  assert.equal(p.paid,studentShift(npcIdentity(id))?240:480);
  if(studentShift(npcIdentity(id)))assert.equal(p.activityMinutes.study,240);
 }
 const b=benchmarkIntegrated({npcs:100,studentJobs:true,social:true,minutes:120,repeats:1,componentIterations:2});
 assert.equal(b.actors,101);assert.equal(b.actorMinutes,12120);assert.match(b.fingerprint,/^[0-9a-f]{64}$/);
 const o={npcs:100,social:true,studentJobs:true,days:2},daily=runMinuteSoak(o),weekly=runMinuteSoak({...o,chunkDays:7});
 assert.deepEqual(verifySoakParity(daily,weekly),[2]);
 const last=daily.checkpoints.at(-1);
 assert.equal(last.actors,101);assert.equal(last.actorMinutes,101*2*1440);
 assert.equal(last.studentPaidMinutes,49*2*240);assert.equal(last.studentStudyMinutes,49*2*240);
 assert.equal(BigInt(last.studentIncomeCents),BigInt(last.studentPaidMinutes)*15n);assert.equal(last.negativeStudents,0);
 const occupancy=auditDistrictOccupancy({npcs:100,social:true,days:1,interval:15});
 assert(occupancy.replayVerified);assert.equal(occupancy.personSamples,101*96);
 for(const id of ['work5','work6','work7','work8','school3','school4','park2'])
  assert(occupancy.venues.find(v=>v.id===id).peakPresent.count>0);
 assert.equal(occupancy.venues.find(v=>v.id==='gym2').capacityMetric,'train');
});

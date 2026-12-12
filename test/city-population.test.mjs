import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,cityPopulationEnabled,npcActor,npcWeek,npcActivationMinute} from '../web/application/minute-population.mjs';
import {cityResidentIds,npcIdentity,playerKnowledge} from '../web/domain/npc-identities.mjs';
import {actorHomePlace,residentSiteOptions,validateDistrictRoster} from '../web/domain/district.mjs';
import {studentShift,studentEmploymentWeek,validateScheduledWorkCapacity} from '../web/domain/student-employment.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcSocialSessions,npcSocialHistories} from '../web/domain/npc-social-state.mjs';
import {benchmarkWorld,benchmarkAdvance,benchmarkIntegrated} from '../scripts/benchmark-minute.mjs';
import {runMinuteSoak,verifySoakParity} from '../scripts/soak-minute.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};
const reload=s=>loadMinuteGame(JSON.stringify(s));
const expand=s=>run(s,{type:'neighborhood.expandCity'}).state;
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
function game(options={}){
 let s=createMinuteGame({profile:'learning',walking:true,population:true,week:weekOf('rest'),...options});
 for(const type of ['neighborhood.enable','neighborhood.generate','neighborhood.expandDistrict','studentEmployment.enable','neighborhood.expandCity'])s=run(s,{type}).state;
 return s;
}
function moveWorker(s,id,place,slot='rest'){
 const a=s.population.actors[id];a.place=place;a.mobility.position={node:place};a.week=weekOf(slot);
}
const full=(social=false)=>benchmarkWorld({npcs:50,studentJobs:true,social});
test('third cohort has immutable unique identities, distinct assigned sites and feasible study/work capacity',()=>{
 const s=full(),ids=activePopulationIds(s.population);
 assert.equal(ids.length,50);assert.equal(cityResidentIds.length,25);
 assert.equal(new Set(ids).size,50);assert.equal(new Set(ids.map(id=>npcIdentity(id).name)).size,50);
 assert.equal(new Set(cityResidentIds.map(id=>npcIdentity(id).appearance)).size,25);
 assert.deepEqual(validateDistrictRoster(['p',...ids].map(npcIdentity)),{residents:51,occupiedUnits:50,
  residential:{home:16,home2:20,home3:15},workplaces:{work:8,work2:5,work3:7,work4:6},
  students:25,studySites:{school:13,school2:12}});
 assert.deepEqual(validateScheduledWorkCapacity(s.population.actors),{work:9,work2:10,work3:7,work4:6});
 for(const id of cityResidentIds){
  const n=npcIdentity(id),a=npcActor(s,id),shift=studentShift(n);
  assert(Object.isFrozen(n));assert.equal(a.residenceUnit,n.home);
  assert.equal(a.place,actorHomePlace(a));assert.deepEqual(a.mobility.position,{node:a.place});
  const sites=residentSiteOptions(n);
  assert.equal(a.studyPlace,sites.studyPlace);
  assert.equal(a.workplace,shift?.workplace??sites.workplace);
  assert.deepEqual(a.week,shift?studentEmploymentWeek(npcWeek(id),n):npcWeek(id));
  assert.equal(a.week.flat().filter(x=>x==='work').length,shift?20:40);
  if(shift)assert.equal(a.week.flat().filter(x=>x==='study').length,20);
  assert.equal(playerKnowledge(s,id),null);
 }
 assert.equal(npcIdentity('g3-26'),null);assert.equal(npcIdentity('g4-51'),null);
});
test('50-NPC activation preserves old actors and history at the current clock without retroactive wages',()=>{
 let old=benchmarkAdvance(benchmarkWorld({npcs:25,studentJobs:true,social:true}),617).state;
 if(old.timeline.activity)old=run(old,{type:'activity.cancel'}).state;
 const snapshot=structuredClone(old),r=run(old,{type:'neighborhood.expandCity'}),s=r.state;
 assert.equal(r.elapsed,0);assert.deepEqual(r.receipts,[]);assert.deepEqual(r.npcReports,{});
 assert.equal(s.timeline.minute,617);assert.equal(s.population.version,4);assert.equal(s.population.citySince,617);
 assert.equal(s.population.studentEmploymentSince,0);assert(cityPopulationEnabled(s.population));
 assert.equal(s.moneyCents,old.moneyCents);assert.deepEqual(s.relationships,old.relationships);assert.deepEqual(s.npcSocial,old.npcSocial);
 for(const id of activePopulationIds(old.population))assert.deepEqual(s.population.actors[id],old.population.actors[id]);
 for(const id of cityResidentIds){
  assert.equal(npcActivationMinute(s.population,id),617);
  assert.equal(npcActor(s,id).timeline.minute,617);assert.equal(npcActor(s,id).timeline.activity,null);
 }
 assert.deepEqual(reload(old),old);assert.deepEqual(reload(s),s);
 assert.deepEqual(expand(old),s);assert.deepEqual(old,snapshot);
 reject(s,{type:'neighborhood.expandCity'},'CITY_POPULATION_ALREADY_ENABLED');
});
test('expansion requires the 25-person cohort, the employment policy and an idle player',()=>{
 reject(benchmarkWorld({npcs:10}),{type:'neighborhood.expandCity'},'DISTRICT_POPULATION_REQUIRED');
 reject(benchmarkWorld({npcs:25}),{type:'neighborhood.expandCity'},'STUDENT_EMPLOYMENT_REQUIRED');
 const busy=run(benchmarkWorld({npcs:25,studentJobs:true}),{type:'activity.start',id:'rest',duration:30}).state;
 reject(busy,{type:'neighborhood.expandCity'},'ACTIVITY_BUSY');
 assert.throws(()=>benchmarkWorld({npcs:50}));
});
test('version four saves reject incomplete cohorts, incorrect site/shift or invalid activation floor',()=>{
 const s=game({minute:617});
 for(const edit of [
  x=>delete x.population.actors['g3-1'],
  x=>delete x.population.actors['g2-1'],
  x=>x.population.actors['g3-26']=structuredClone(x.population.actors['g3-1']),
  x=>x.population.version=3,
  x=>x.population.citySince=618,
  x=>x.population.citySince=616,
  x=>delete x.population.studentEmploymentSince,
  x=>x.population.actors['g3-12'].residenceUnit='b03-20',
  x=>x.population.actors['g3-12'].studyPlace='school',
  x=>x.population.actors['g3-12'].workplace='work3',
  x=>x.population.actors['g3-12'].week[0][18]='rest',
  x=>x.population.actors['g3-1'].activity={id:'rest',start:616,end:627,practicePercent:0}
 ]){
  const copy=structuredClone(s);edit(copy);assert.throws(()=>reload(copy));
 }
});
test('new student reaches the actual second study site and workplace before earning the correct wages',()=>{
 const id='g3-12',s=full();
 assert.equal(npcActor(s,id).place,'home3');
 assert.equal(npcActor(s,id).studyPlace,'school2');assert.equal(npcActor(s,id).workplace,'work4');
 const studyStart=benchmarkAdvance(s,600).state;
 assert.equal(npcActor(studyStart,id).place,'school2');
 const studied=benchmarkAdvance(reload(studyStart),240);
 assert.equal(studied.npcReports[id].activityMinutes.study,240);assert.equal(studied.npcReports[id].paid,0);
 const atWork=benchmarkAdvance(studied.state,240).state;
 assert.equal(npcActor(atWork,id).timeline.minute,1080);assert.equal(npcActor(atWork,id).place,'work4');
 const worked=benchmarkAdvance(reload(atWork),240);
 assert.equal(worked.npcReports[id].paid,240);assert.equal(worked.npcReports[id].activityMinutes.work,240);
 const wages=worked.npcReports[id].receipts.filter(e=>e.reason==='activity.income').reduce((n,e)=>n+BigInt(e.deltaCents),0n);
 assert.equal(wages,3600n);
 const home=benchmarkAdvance(worked.state,120).state;
 assert.equal(npcActor(home,id).place,'home3');assert.deepEqual(reload(home),home);
 assert.deepEqual(home,benchmarkAdvance(s,1440).state);
});
test('new private residences do not reveal identity until an actual public conversation',()=>{
 let s=game({minute:1200,place:'home3'}),id='g3-11';
 assert.deepEqual(localNpcContacts(s),[]);
 reject(s,{type:'encounter.start',npcId:id,duration:5},'NPC_NOT_NEARBY');
 s.place='park';s.mobility.position={node:'park'};
 moveWorker(s,id,'park');
 assert.equal(localNpcContacts(s).find(n=>n.id===id).name,npcIdentity(id).appearance);
 assert.equal(playerKnowledge(s,id),null);
 const active=run(s,{type:'encounter.start',npcId:id,duration:5}).state;
 const done=run(reload(active),{type:'advance',minutes:5}).state;
 assert.deepEqual(playerKnowledge(done,id),{id,name:npcIdentity(id).name});
 assert.equal(done.encounters.history[id].minutes,5);
 assert.equal(Object.keys(done.relationships.edges).length,6);
 assert.deepEqual(reload(done),done);
 const forged=structuredClone(done);forged.population.citySince=1201;
 assert.throws(()=>reload(forged));
});
test('autonomous encounter across old and new cohorts observes time, place and activation constraints',()=>{
 let s=game({minute:1200,place:'work'});
 for(const id of activePopulationIds(s.population)){
  if(!studentShift(npcIdentity(id)))moveWorker(s,id,actorHomePlace(npcActor(s,id)));
 }
 moveWorker(s,'g2-7','park','social');moveWorker(s,'g3-11','park','rest');
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const r=auto(s,15),pair=npcSocialSessions(r.state.npcSocial).find(a=>a.participants.includes('g3-11'));
 assert.ok(pair);assert.deepEqual(pair.participants,['g2-7','g3-11']);
 const end=auto(reload(r.state),pair.end-pair.start);
 const h=npcSocialHistories(end.state.npcSocial).find(h=>h.participants.includes('g3-11'));
 assert.ok(h);assert.equal(h.minutes,pair.end-pair.start);
 assert.equal(end.npcReports['g3-11'].activityMinutes.conversation,h.minutes);
 assert.equal(playerKnowledge(end.state,'g3-11'),null);
 assert.deepEqual(reload(end.state),end.state);
 const forged=structuredClone(end.state);forged.population.citySince=pair.start+1;
 assert.throws(()=>reload(forged));
});
test('50-NPC integrated engine and multi-day soak preserve exact state, actor time and wage trace',()=>{
 const s=full(true),r=benchmarkAdvance(s,1440);
 let current=s;
 for(let i=0;i<24;i++)current=reload(benchmarkAdvance(current,60).state);
 assert.deepEqual(current,r.state);assert.equal(Object.keys(r.npcReports).length,50);
 for(const id of activePopulationIds(s.population)){
  const p=r.npcReports[id];assert.equal(p.elapsed,1440);
  assert.equal(npcActor(r.state,id).timeline.minute,1440);
  assert.equal(Object.values(p.activityMinutes).reduce((a,b)=>a+b,0),1440);
 }
 const b=benchmarkIntegrated({npcs:50,studentJobs:true,social:true,minutes:120,repeats:1,componentIterations:2});
 assert.equal(b.actors,51);assert.equal(b.actorMinutes,6120);assert.equal(b.studentJobs,true);
 assert.match(b.fingerprint,/^[0-9a-f]{64}$/);
 const o={npcs:50,social:true,studentJobs:true,days:2},daily=runMinuteSoak(o),weekly=runMinuteSoak({...o,chunkDays:7});
 assert.deepEqual(verifySoakParity(daily,weekly),[2]);
 const last=daily.checkpoints.at(-1);
 assert.equal(last.actors,51);assert.equal(last.actorMinutes,51*2*1440);
 assert(last.studentPaidMinutes>=24*2*3*60);
 assert(last.studentStudyMinutes>=24*2*3*60);
 assert.equal(BigInt(last.studentIncomeCents),BigInt(last.studentPaidMinutes)*15n);
 assert.equal(last.negativeStudents,0);
});

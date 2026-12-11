import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor,npcWeek,studentEmploymentEnabled} from '../web/application/minute-population.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {studentShift,studentEmploymentWeek,validateScheduledWorkCapacity} from '../web/domain/student-employment.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {runMinuteSoak,verifySoakParity} from '../scripts/soak-minute.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};
const enable=s=>run(s,{type:'studentEmployment.enable'}).state;
const reload=s=>loadMinuteGame(JSON.stringify(s));
const students=s=>activePopulationIds(s.population).filter(id=>studentShift(npcIdentity(id)));
const base=()=>benchmarkWorld({npcs:25});
test('student shifts preserve studies, sleep, meals and weekends and fit the available scheduled work posts',()=>{
 const s=enable(base()),ids=students(s);
 assert.equal(ids.length,12);
 assert.equal(ids.filter(id=>studentShift(npcIdentity(id)).workplace==='work').length,7);
 assert.equal(ids.filter(id=>studentShift(npcIdentity(id)).workplace==='work2').length,5);
 const count=(week,id)=>week.flat().filter(x=>x===id).length;
 for(const id of ids){
  const before=npcWeek(id),after=npcActor(s,id).week,shift=studentShift(npcIdentity(id));
  assert.deepEqual(after,studentEmploymentWeek(before,npcIdentity(id)));
  assert.equal(count(after,'work'),20);
  for(const action of ['study','sleep','eat','hygiene'])assert.equal(count(after,action),count(before,action));
  assert.deepEqual(after.slice(5),before.slice(5));
  assert.equal(npcActor(s,id).workplace??'work',shift.workplace);
  assert.equal(npcIdentity(id).job,'Estudiante');
 }
 assert.deepEqual(validateScheduledWorkCapacity(s.population.actors),{work:9,work2:10});
 assert.equal(studentShift(npcIdentity('p')),null);
});
test('activation is prospective and preserves active NPC activities, identity, balances and relationships',()=>{
 let before=benchmarkAdvance(base(),617).state;
 if(before.timeline.activity)before=run(before,{type:'activity.cancel'}).state;
 const snapshot=structuredClone(before),r=run(before,{type:'studentEmployment.enable'}),s=r.state;
 assert.equal(s.timeline.minute,617);assert.equal(r.elapsed,0);assert.deepEqual(r.receipts,[]);
 assert.equal(s.population.studentEmploymentSince,617);assert.equal(studentEmploymentEnabled(s.population),true);
 assert.equal(s.moneyCents,before.moneyCents);assert.deepEqual(s.relationships,before.relationships);
 assert.deepEqual(s.timeline,before.timeline);
 for(const id of activePopulationIds(s.population)){
  const old=before.population.actors[id],next=s.population.actors[id];
  if(!students(s).includes(id)){assert.deepEqual(next,old);continue;}
  const {week:oldWeek,workplace:oldPlace,...oldOther}=old;
  const {week:newWeek,workplace:newPlace,...newOther}=next;
  assert.deepEqual(newOther,oldOther);
 }
 assert.deepEqual(reload(s),s);assert.deepEqual(before,snapshot);
 assert.deepEqual(reload(before),before);
 reject(s,{type:'studentEmployment.enable'},'STUDENT_EMPLOYMENT_ALREADY_ENABLED');
});
test('policy rejects unavailable population, busy player and modified student agenda without partial changes',()=>{
 reject(benchmarkWorld({npcs:10}),{type:'studentEmployment.enable'},'DISTRICT_POPULATION_REQUIRED');
 reject(createMinuteGame({walking:true}),{type:'studentEmployment.enable'},'RELATIONSHIPS_REQUIRED');
 const busy=run(base(),{type:'activity.start',id:'rest',duration:30}).state;
 reject(busy,{type:'studentEmployment.enable'},'ACTIVITY_BUSY');
 const custom=base();custom.population.actors.f.week[0][16]='study';
 reject(custom,{type:'studentEmployment.enable'},'STUDENT_ROUTINE_CUSTOM');
 const overbooked=base();overbooked.population.actors.m.week[0][18]='work';overbooked.population.actors.n1.week[0][18]='work';
 // A direct roster capacity check also rejects overbooking by a forged third shift.
 const actors=Object.fromEntries(Array.from({length:10},(_,i)=>['x'+i,{week:Array.from({length:7},()=>Array(24).fill('work'))}]));
 assert.throws(()=>validateScheduledWorkCapacity(actors),{code:'DISTRICT_SHIFT_CAPACITY'});
});
test('saved employment policy rejects invalid activation, shift or assigned site',()=>{
 const s=enable(base());
 for(const edit of [
  x=>x.population.studentEmploymentSince=1,
  x=>delete x.population.studentEmploymentSince,
  x=>x.population.actors.f.week[0][18]='rest',
  x=>x.population.actors['g2-6'].workplace='work',
  x=>x.population.actors['g2-6'].activity={id:'work',start:0,end:60,practicePercent:0}
 ]){
  const copy=structuredClone(s);edit(copy);assert.throws(()=>reload(copy));
 }
});
test('paid student work follows physical travel and exactly settles actual wages',()=>{
 const s=enable(base());
 const r=benchmarkAdvance(s,1440);
 for(const id of students(s)){
  const p=r.npcReports[id],a=npcActor(r.state,id);
  assert(p.paid>=3*60&&p.paid<=4*60);
  assert(p.activityMinutes.study>=3*60);
  assert.equal(p.paid,p.activityMinutes.work);
  const wage=p.receipts.filter(e=>e.reason==='activity.income').reduce((n,e)=>n+BigInt(e.deltaCents),0n);
  assert.equal(wage,BigInt(p.paid)*15n);
  assert(p.walkedMeters>0);
  assert.equal(a.timeline.minute,1440);
 }
 assert.deepEqual(reload(r.state),r.state);
 const before=enable(base()),id='g2-6';
 const at=benchmarkAdvance(before,16*60).state,a=npcActor(at,id);
 assert.equal(a.place,'work2');
 const next=benchmarkAdvance(at,1);
 assert.equal(next.npcReports[id].paid,1);
 assert.equal(npcActor(next.state,id).moneyCents,String(BigInt(a.moneyCents)+15n));
});
test('one-week part-time pilot preserves study and produces net wages without altering other actors',()=>{
 const initial=enable(base()),baseline=benchmarkAdvance(base(),10080),r=benchmarkAdvance(initial,10080);
 for(const id of students(initial)){
  const p=r.npcReports[id];
  assert(p.paid>=18*60&&p.paid<=20*60);
  assert(p.activityMinutes.study>=18*60);
  assert.equal(p.activityMinutes.study,baseline.npcReports[id].activityMinutes.study);
  assert(BigInt(npcActor(r.state,id).moneyCents)>BigInt(npcActor(initial,id).moneyCents));
 }
 assert.equal(r.state.moneyCents,baseline.state.moneyCents);
 for(const id of activePopulationIds(initial.population).filter(id=>!students(initial).includes(id)))
  assert.deepEqual(npcActor(r.state,id),npcActor(baseline.state,id));
});
test('student employment replay verifies actual wages and study minutes across daily and multi-day saves',()=>{
 const options={npcs:25,social:true,studentJobs:true,days:2};
 const daily=runMinuteSoak(options),weekly=runMinuteSoak({...options,chunkDays:7});
 assert.deepEqual(verifySoakParity(daily,weekly),[2]);
 const last=daily.checkpoints.at(-1);
 assert(last.studentPaidMinutes>=12*2*3*60);
 assert.equal(BigInt(last.studentIncomeCents),BigInt(last.studentPaidMinutes)*15n);
 assert(last.studentStudyMinutes>=12*2*3*60);
 assert.equal(last.negativeStudents,0);
 assert.throws(()=>runMinuteSoak({npcs:10,studentJobs:true}));
});

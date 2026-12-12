import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {captureDistrictOccupancy,createOccupancyAccumulator,auditDistrictOccupancy} from '../scripts/occupancy-minute.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {districtPlaces} from '../web/domain/district.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r.state;};
const venue=(a,id)=>a.venues.find(v=>v.id===id);
test('initial 50-NPC occupancy counts actual residents and Alex once, not planned jobs or studies',()=>{
 const s=benchmarkWorld({npcs:50,studentJobs:true}),before=structuredClone(s);
 const a=captureDistrictOccupancy(s);
 assert.equal(a.actors,51);assert.equal(a.offNode,0);assert.equal(a.travelling,0);
 assert.equal(Object.keys(a.byPlace).length,districtPlaces.length);
 assert.deepEqual(['home','home2','home3'].map(id=>a.byPlace[id].present),[16,20,15]);
 for(const id of ['work','work2','work3','work4','school','school2','gym','park'])assert.equal(a.byPlace[id].present,0);
 for(const p of Object.values(a.byPlace))assert.equal(p.work+p.study+p.train+p.social+p.conversation,0);
 assert.deepEqual(s,before);
});
test('physical transit is not attributed to either endpoint before actual arrival',()=>{
 let s=createMinuteGame({profile:'basic',walking:true});
 s=run(s,{type:'activity.start',id:'travel',destination:'home3'});
 s=run(s,{type:'advance',minutes:8});
 const middle=captureDistrictOccupancy(s);
 assert.equal(middle.actors,1);assert.equal(middle.offNode,1);assert.equal(middle.travelling,1);
 assert(Object.values(middle.byPlace).every(p=>p.present===0));
 const arrived=run(s,{type:'advance',minutes:7});
 const end=captureDistrictOccupancy(arrived);
 assert.equal(end.offNode,0);assert.equal(end.travelling,0);assert.equal(end.byPlace.home3.present,1);
 const first=run(createMinuteGame({walking:true}),{type:'activity.start',id:'travel',destination:'home3'});
 const cancelled=run(run(first,{type:'advance',minutes:1}),{type:'activity.cancel'});
 const idle=captureDistrictOccupancy(cancelled);assert.equal(idle.offNode,1);assert.equal(idle.travelling,0);
});
test('occupancy distinguishes active work and study from stationary visitors and scheduled intentions',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,minute:600,place:'gym',week:weekOf('train')});
 const m=s.population.actors.m,f=s.population.actors.f;
 m.place='work';m.mobility.position={node:'work'};m.week=weekOf('work');
 f.place='work';f.mobility.position={node:'work'};f.week=weekOf('rest');
 const before=captureDistrictOccupancy(s);
 assert.equal(before.byPlace.work.present,2);assert.equal(before.byPlace.work.work,0);
 s=run(s,{type:'routine.advance',minutes:1});
 const after=captureDistrictOccupancy(s);
 assert.equal(after.byPlace.work.present,2);assert.equal(after.byPlace.work.work,1);
 assert.equal(after.byPlace.gym.present,1);assert.equal(after.byPlace.gym.train,1);
 assert.equal(after.byPlace.school.study,0);
 const employed=benchmarkAdvance(benchmarkWorld({npcs:50,studentJobs:true}),601).state;
 const atSchool=captureDistrictOccupancy(employed);
 assert.equal(atSchool.byPlace.school2.study,12);
 assert(atSchool.byPlace.school2.present>=12);
});
test('accumulator measures the right capacity metric, preserves sampled peaks and distinguishes weekdays from weekends',()=>{
 const acc=createOccupancyAccumulator();
 const snapshot=(minute,present,work,park,gym,train)=>{
  const s=captureDistrictOccupancy(createMinuteGame({minute}));
  s.byPlace.home.present=0;
  Object.assign(s.byPlace.work,{present,work});s.byPlace.park.present=park;
  Object.assign(s.byPlace.gym,{present:gym,train});
  s.actors=present+park+gym;return s;
 };
 acc.observe(snapshot(1,12,10,40,31,30));
 acc.observe(snapshot(6,13,11,41,32,31));
 acc.observe(snapshot(4*1440+1,12,9,38,33,20));
 const a=acc.summary(),work=venue(a,'work'),park=venue(a,'park'),gym=venue(a,'gym');
 assert.equal(a.samples,3);assert.equal(a.coarse15Samples,2);
 assert.equal(work.capacityMetric,'work');assert.equal(work.samplesAtLimit,1);assert.equal(work.samplesAboveLimit,1);
 assert.deepEqual(work.peakPresent,{count:13,minute:6});assert.deepEqual(work.peakUse,{count:11,minute:6});
 assert.equal(work.coarse15PeakUse.count,10);assert.equal(work.maxUseAtHour.weekday[0],11);assert.equal(work.maxUseAtHour.weekend[0],9);
 assert.equal(park.capacityMetric,'present');assert.equal(park.samplesAboveLimit,1);
 assert.equal(gym.capacityMetric,'train');assert.equal(gym.peakPresent.count,33);assert.equal(gym.peakUse.count,31);
 assert.equal(gym.samplesAboveLimit,1);assert.equal(gym.maxPresentAtHour.weekend[0],33);
 a.venues[0].presentSum=-1;assert.notEqual(acc.summary().venues[0].presentSum,-1);
 assert.throws(()=>acc.observe(snapshot(6,13,11,41,32,31)),/chronological/);
});
test('real 25-NPC sampled day matches full advance and both sampling cadences agree on state and traces',()=>{
 const options={npcs:25,social:true,days:1};
 const fine=auditDistrictOccupancy({...options,interval:5}),coarse=auditDistrictOccupancy({...options,interval:15});
 assert.equal(fine.samples,288);assert.equal(fine.coarse15Samples,96);assert.equal(coarse.samples,96);
 assert.equal(fine.actors,26);assert.equal(fine.personSamples,26*288);
 assert(fine.replayVerified);assert(coarse.replayVerified);assert(fine.completedSessions>0);
 for(const k of ['stateFingerprint','traceFingerprint','saveBytes','completedSessions'])assert.equal(fine[k],coarse[k]);
 for(const v of fine.venues){
  const c=venue(coarse,v.id);
  assert.deepEqual(v.coarse15PeakPresent,c.peakPresent);assert.deepEqual(v.coarse15PeakUse,c.peakUse);
  assert(v.peakPresent.count>=c.peakPresent.count);assert(v.peakUse.count>=c.peakUse.count);
 }
});
test('occupancy rejects unsupported settings and CLI reports an exact non-social replay',()=>{
 for(const bad of [{npcs:10},{days:0},{days:8},{interval:2},{social:'yes'}])assert.throws(()=>auditDistrictOccupancy(bad));
 const script=fileURLToPath(new URL('../scripts/occupancy-minute.mjs',import.meta.url));
 const r=spawnSync(process.execPath,[script,'--npcs=25','--days=1','--interval=15','--social=off'],{encoding:'utf8',timeout:30000});
 assert.equal(r.status,0,r.stderr||r.stdout);
 const records=r.stdout.trim().split('\n'),summary=JSON.parse(records.find(l=>l.startsWith('OCCUPANCY_SUMMARY ')).slice('OCCUPANCY_SUMMARY '.length));
 assert.equal(summary.social,false);assert.equal(summary.completedSessions,0);assert.equal(summary.samples,96);assert(summary.replayVerified);
 assert.equal(records.filter(l=>l.startsWith('OCCUPANCY_VENUE ')).length,districtPlaces.length);
});

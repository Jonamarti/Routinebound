import test from 'node:test';
import assert from 'node:assert/strict';
import {createScaleDistrictPlan,validateScaleDistrictPlan,plannedScaleWeek} from '../web/domain/scale-district-plan.mjs';
import {districtPlaces,districtBuildings,districtWalkingEdges} from '../web/domain/district.mjs';

test('prospective scale cohorts extend the baseline without changing legacy catalogue',()=>{
 const before=JSON.stringify([districtPlaces,districtBuildings,districtWalkingEdges]);
 for(const target of [100,250,500,1000]){
  const p=createScaleDistrictPlan(target),s=validateScaleDistrictPlan(p),extra=target-100;
  assert.equal(s.newResidents,extra);
  assert.equal(s.sectors,extra/50);
  assert.equal(s.occupiedDwellings,extra);
  assert.equal(s.students,extra/2);
  assert.equal(s.paidHours,extra*30);
  assert.equal(s.studyHours,extra*10);
  assert(s.maxScheduledWorkers<=10&&s.maxAssignedStudents<=16);
  assert.deepEqual(p,createScaleDistrictPlan(target));
  assert(Object.isFrozen(p)&&p.residents.every(Object.isFrozen));
 }
 assert.equal(JSON.stringify([districtPlaces,districtBuildings,districtWalkingEdges]),before);
 assert.throws(()=>createScaleDistrictPlan(300),{code:'SCALE_UNSUPPORTED_TARGET'});
});
test('larger cohorts retain the same identities, sites and topology prefix',()=>{
 const a=createScaleDistrictPlan(250),b=createScaleDistrictPlan(500),c=createScaleDistrictPlan(1000);
 for(const key of ['residents','sectors','places','buildings','edges']){
  assert.deepEqual(b[key].slice(0,a[key].length),a[key]);
  assert.deepEqual(c[key].slice(0,b[key].length),b[key]);
 }
 for(const n of c.residents){
  const week=plannedScaleWeek(n);
  assert.equal(week.length,7);
  for(const day of week){
   assert.equal(day.length,24);
   assert(day.filter(x=>x==='sleep').length>=6);
   assert.equal(day.filter(x=>x==='eat').length,3);
  }
  assert.notEqual(plannedScaleWeek(n)[0],week[0]);
 }
});
test('prospective validator rejects duplicate identity, duplicate housing overload and disconnected geography',()=>{
 const plan=createScaleDistrictPlan(250);
 const dup=structuredClone(plan);dup.residents[1].id=dup.residents[0].id;
 assert.throws(()=>validateScaleDistrictPlan(dup),{code:'SCALE_DUPLICATE_RESIDENT'});
 const housing=structuredClone(plan);
 housing.residents[1].home=housing.residents[0].home;
 housing.residents[2].home=housing.residents[0].home;
 assert.throws(()=>validateScaleDistrictPlan(housing),{code:'SCALE_RESIDENCE_CAPACITY'});
 const disconnected=structuredClone(plan);
 disconnected.edges.splice(1,1);
 assert.throws(()=>validateScaleDistrictPlan(disconnected),{code:'SCALE_DISCONNECTED_SECTOR'});
 const shortcut=structuredClone(plan);shortcut.edges.push(['home4','home5',80]);
 assert.throws(()=>validateScaleDistrictPlan(shortcut),{code:'SCALE_INVALID_EDGE'});
});
test('prospective validator rejects overbooked study and paid work',()=>{
 const study=structuredClone(createScaleDistrictPlan(250));
 const school=study.places.find(p=>p.kind==='study');
 school.capacity=1;
 assert.throws(()=>validateScaleDistrictPlan(study),{code:'SCALE_STUDY_CAPACITY'});
 const work=structuredClone(createScaleDistrictPlan(250));
 work.places.find(p=>p.kind==='work').capacity=1;
 assert.throws(()=>validateScaleDistrictPlan(work),{code:'SCALE_WORK_CAPACITY'});
});

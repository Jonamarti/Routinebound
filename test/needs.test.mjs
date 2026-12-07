import test from 'node:test';
import assert from 'node:assert/strict';
import {initialNeeds, restoredNeeds, validNeeds, needKeys, learningQuality, advanceNeeds, prioritizeCare} from '../web/domain/needs.mjs';
import {activities, initial, step, move, decide, load} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {runScenario} from '../web/debug/core.mjs';
const readNeeds = state => Object.fromEntries(needKeys.map(key => [key, state[key]]));

// Frozen pre-extraction formulas from engine.mjs at 2e02827; test-only oracle.
function legacyHour(input,id,a) {
  const s=readNeeds(input), clamp=v=>Math.max(0,Math.min(100,v));
  const quality=Math.max(.15,Math.min(1,s.energy/45,s.satiety/40,s.hydration/40,s.health/60,1-s.stress/130));
  s.energy=clamp(s.energy+(a.energy||0));
  s.satiety=clamp(s.satiety-3+(a.satiety||0));
  s.hydration=clamp(s.hydration-2.5+(a.hydration||0));
  s.hygiene=clamp(s.hygiene-1+(a.hygiene||0));
  s.stress=clamp(s.stress+(a.stress||0));
  const deficits=[s.energy,s.satiety,s.hydration,s.hygiene].filter(v=>v<15).length;
  s.health=clamp(s.health-(deficits*.4)-(s.stress>90?.2:0)+(deficits===0&&s.stress<70&&id==='sleep'?.35:0));
  return {quality,needs:s,deficits};
}
function legacyChoice(s,id) {
  if(s.hydration<12&&id!=='sleep'&&id!=='eat')return 'water';
  else if(s.energy<10&&(activities[id].energy||0)<0)return 'sleep';
  else if(s.satiety<12&&s.money>=3&&id!=='sleep'&&id!=='eat')return 'eat';
  return id;
}
const profiles=['full','learning','basic'];

test('canonical need keys, initial defaults and debug restoration are independent',()=>{
  const a=initialNeeds(), b=initialNeeds();
  assert.deepEqual(Object.keys(a),needKeys);assert.deepEqual(a,{energy:85,satiety:85,hydration:85,hygiene:90,health:100,stress:10});
  a.energy=0;assert.equal(b.energy,85);
  assert.deepEqual(restoredNeeds(),{energy:100,satiety:100,hydration:100,hygiene:100,health:100,stress:0});
  assert.deepEqual(readNeeds(initial()),b);
});
test('needs schema rejects each missing, nonfinite, nonnumeric or out of range field',()=>{
  for(const key of needKeys)for(const bad of [undefined,null,NaN,Infinity,-Infinity,-.01,100.01,'25']){
    const s={...initial(),[key]:bad};assert.equal(validNeeds(s),false,key+': '+String(bad));
    assert.throws(()=>load(JSON.stringify(s)));
  }
  assert.ok(validNeeds(initialNeeds()));assert.equal(validNeeds(null),false);
  assert.ok(validNeeds(Object.fromEntries(needKeys.map(key=>[key,0]))));
  assert.ok(validNeeds(restoredNeeds()));
});
test('hourly needs and learning quality exactly match legacy formulas for all actions and boundary inputs',()=>{
  const cases=[initialNeeds(),restoredNeeds(),...[
    0,.1,9.999,10,11.999,12,14.999,15,17.5,18,40,45,60,69.999,70,90,90.001,99.9,100
  ].map(v=>Object.fromEntries(needKeys.map(key=>[key,v]))),
  {energy:14.5,satiety:17.5,hydration:17.5,hygiene:16,health:20,stress:94}];
  let cells=0;
  for(const s of cases)for(const [id,a] of Object.entries(activities)){
    const before=structuredClone(s),expected=legacyHour(s,id,a);
    assert.deepEqual(advanceNeeds(Object.freeze(s),id,a),{needs:expected.needs,deficits:expected.deficits},id);
    assert.equal(learningQuality(s),expected.quality);assert.ok(validNeeds(expected.needs));assert.deepEqual(s,before);
    cells++;
  }
  assert.equal(cells,22*10);
});
test('health uses post-activity deficits and strict stress/sleep thresholds',()=>{
  const s={energy:5,satiety:18,hydration:17.5,hygiene:16,health:50,stress:73};
  assert.deepEqual(advanceNeeds(s,'sleep',activities.sleep),{needs:{energy:15,satiety:15,hydration:15,hygiene:15,health:50,stress:70},deficits:0});
  assert.equal(advanceNeeds({...s,stress:72},'sleep',activities.sleep).needs.health,50.35);
  const a=advanceNeeds({...s,energy:0,satiety:0,hydration:0,hygiene:0,stress:89},'work',activities.work);
  assert.equal(a.deficits,4);assert.equal(a.needs.health,50-1.6-.2);
  assert.equal(advanceNeeds({...s,health:0},'work',activities.work).needs.health,0);
  assert.equal(advanceNeeds({...s,health:100,stress:0},'sleep',activities.sleep).needs.health,100);
});
test('priority policy matches legacy across exact boundaries and affordable/unaffordable cases',()=>{
  let cells=0;
  for(const hydration of [0,11.999,12,85])for(const energy of [0,9.999,10,85])for(const satiety of [0,11.999,12,85])for(const money of [0,2,3,100])for(const id of Object.keys(activities)){
    const s={hydration,energy,satiety,money};
    assert.equal(prioritizeCare(s,id,activities[id].energy,money>=3),legacyChoice(s,id));
    cells++;
  }
  assert.equal(cells,2560);
});
test('urgent care, travel and affordability continue to use actual executed activity in all profiles',()=>{
  const cases=[
    [{place:'work',hydration:5,energy:2,satiety:2},'work','water'],
    [{place:'work',hydration:85,energy:2,satiety:2},'work','travel'],
    [{place:'home',satiety:2,moneyCents:'300'},'rest','eat'],
    [{place:'home',satiety:2,moneyCents:'200'},'eat','rest'],
    [{place:'home',hydration:5,energy:2},'travel','rest'],
    [{place:'gym',hydration:5,energy:2},'travel','travel'],
    [{place:'home',energy:5,hydration:5},'sleep','sleep']
  ];
  for(const profile of profiles)for(const [patch,planned,actual] of cases){
    const s={...initial(profile),...patch},before=structuredClone(s);
    const r=executeCommand(s,{type:'activity',id:planned});
    assert.ok(r.ok,profile+': '+planned);assert.equal(r.state.last.actual,actual);
    assert.deepEqual(readNeeds(r.state),legacyHour(s,actual,activities[actual]).needs);
    assert.deepEqual(s,before);
    for(const key of needKeys)assert.equal(r.trace[0].delta.needs[key],r.state[key]-s[key]);
  }
});
test('movement and midnight diagnostics retain previous physiological and financial effects',()=>{
  for(const profile of profiles){
    const s={...initial(profile),hour:23,energy:0,satiety:1,hydration:1,hygiene:1,health:50,moneyCents:'10000'};
    const t=move(s,'gym');assert.equal(t.hour,24);assert.equal(t.moneyCents,'8800');
    assert.deepEqual(readNeeds(t),legacyHour(s,'travel',activities.travel).needs);
    assert.ok(t.log.includes('Necesidades críticas: revisa la rutina.'));
    assert.ok(t.log.includes('Gastos diarios de vivienda y servicios: 12,00 €'));
  }
});
test('learning uses pre-tick quality rather than the reduced post-tick needs',()=>{
  const s={...initial('learning'),place:'school',energy:45,satiety:40,hydration:40,health:60,stress:0};
  const t=step(s,'study');assert.equal(learningQuality(s),1);
  assert.ok(learningQuality(t)<1);assert.equal(t.skills.coding,100*(1-Math.exp(-.012)));
  assert.equal(step({...s,modules:initial('basic').modules},'study').skills.coding,0);
});
test('seven day integration checks legacy physiological parity every tick and continuation across profiles',()=>{
  for(const profile of profiles){
    let s=initial(profile), restored;
    for(let i=0;i<168;i++){
      if(s.event)s=decide(s,false);
      const t=step(s),actual=t.last.actual;
      assert.deepEqual(readNeeds(t),legacyHour(s,actual,activities[actual]).needs,profile+' hour '+s.hour);
      s=t;if(s.hour===84)restored=load(JSON.stringify(s));
      if(s.hour>84){if(restored.event)restored=decide(restored,false);restored=step(restored);assert.deepEqual(restored,s);}
    }
    assert.equal(s.hour,168);
  }
});
test('debug restoration and normal hour advancement share canonical needs and remain profile-independent',()=>{
  for(const profile of profiles){
    const result=runScenario(['profile.set '+profile,'needs.set health 50','needs.restore','time.advance 1h']);
    assert.ok(result.ok);
    assert.deepEqual(readNeeds(result.state),legacyHour(restoredNeeds(),'sleep',activities.sleep).needs);
  }
});

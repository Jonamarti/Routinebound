import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,minuteActivities} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor,replaceNpcActor} from '../web/application/minute-population.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
import {automaticHydrationThreshold} from '../web/domain/secondary-actions.mjs';
import {skillKeys} from '../web/domain/learning.mjs';
import {compareIndexedSocial,verifyIndexedSocialReplay} from '../scripts/compare-indexed-social.mjs';
import {quietWorkDescriptor} from '../web/application/quiet-compact-work.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const common=({skills,memory,...rest})=>rest;
function equalActors(a,b){
 assert.deepEqual(common(a),common(b));
 for(const k of skillKeys){
  assert(Math.abs(a.skills[k]-b.skills[k])<1e-8);
  assert(Math.abs(a.memory[k]-b.memory[k])<1e-8);
 }
}
function fixture(minute,{duration=120,hydration=true,needsHydration=600000,remainder=17,rich=false}={}){
 let world=createMinuteGame({profile:'learning',walking:true,population:true,minute});
 const ids=activePopulationIds(world.population);world.automaticHydration=hydration;
 for(const id of ids){
  const a=npcActor(world,id);a.place=a.workplace??'work';a.mobility.position={node:a.place};
  a.needs.hydration=needsHydration;a.payrollRemainder=remainder;
  if(rich&&id==='f')a.moneyCents=(BigInt(maxMoneyCents)-225n).toString();
  world.population=replaceNpcActor(world.population,id,run(a,{type:'activity.start',id:'work',duration,practicePercent:37}).state);
 }
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 return {world,ids};
}
const plan=(minute,ids,detailed=[])=>({minute,lod0:['p'],lod1:ids.filter(id=>detailed.includes(id)),
 lod2:[],lod3:ids.filter(id=>!detailed.includes(id)),lod4:[]});
function labFor(f,deferQuietWork){
 const lab=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep:true,deferQuietWork});
 lab.enableIndexedSocial(f.world);lab.applyDetailPlan(plan(f.world.timeline.minute,f.ids));return lab;
}
function step(eager,lazy,until,ids){
 const x=eager.advanceIndexedSocial(until),y=lazy.advanceIndexedSocial(until);
 for(const k of ['reports','started','completed','promotions','socialMetrics'])assert.deepEqual(y[k],x[k]);
 assert.deepEqual(lazy.socialView(),eager.socialView());
 for(const id of ids)equalActors(lazy.readActor(id),eager.readActor(id));
 return y;
}
test('quiet work settles wages and fractional carry once per slice, then promotes without replaying payroll',()=>{
 const descriptor=minuteActivities.work,wage=descriptor.incomeCents;
 try{
  descriptor.incomeCents='901';
  const f=fixture(540),eager=labFor(f,false),lazy=labFor(f,true);
  const a=step(eager,lazy,555,f.ids);assert.equal(a.metrics.quietWork.deferredSlices,f.ids.length);
  for(const id of f.ids){assert.equal(a.reports[id].paid,15);assert.equal(a.reports[id].ledger['activity.income'],'225');}
  const b=step(eager,lazy,570,f.ids);assert.equal(b.metrics.quietWork.deferredSlices,f.ids.length);
  const c=step(eager,lazy,585,f.ids);assert.equal(c.metrics.quietWork.deferredSlices,f.ids.length);
  const id=f.ids[0],stored=lazy.inspectRepresentations(),entry=stored.residents.find(e=>e.id===id);
  assert.equal(entry.record.minute,540);assert.equal(entry.workLease.minute,585);
  assert.equal(entry.record.payrollRemainder,2);assert.equal(c.reports[id].ledger['activity.income'],'226');
  assert.equal(entry.record.moneyCents,(BigInt(npcActor(f.world,id).moneyCents)+676n).toString());
  assert.equal(lazy.readActor(id).timeline.minute,585);assert.equal(lazy.view(id).record.minute,585);
  assert.equal(lazy.spatialActor(id).timeline.minute,585);assert.deepEqual(lazy.inspectRepresentations(),stored);
  equalActors(eager.pin(id),lazy.pin(id));assert.equal(lazy.view(id).lod,1);
  assert.throws(()=>lazy.demote(id),/HYBRID_DEMOTION_BLOCKED/);
  step(eager,lazy,600,f.ids);
  for(const lab of [eager,lazy]){lab.unpin(id);lab.demote(id);}
  for(const t of [615,630,645,660])step(eager,lazy,t,f.ids);
 }finally{descriptor.incomeCents=wage;}
});
test('quiet work stops strictly before automatic hydration crossing and retains the actual drink minute',()=>{
 const f=fixture(540,{needsHydration:automaticHydrationThreshold+44*250}),eager=labFor(f,false),lazy=labFor(f,true);
 for(const t of [555,570]){
  const y=step(eager,lazy,t,f.ids);assert.equal(y.metrics.quietWork.deferredSlices,f.ids.length);
  assert(f.ids.every(id=>y.reports[id].automaticWaterMinutes===0));
 }
 const y=step(eager,lazy,585,f.ids);assert.equal(y.metrics.quietWork.settlements,f.ids.length);
 assert.equal(y.metrics.quietWork.deferredSlices,0);
 for(const id of f.ids)assert.equal(lazy.readActor(id).needs.hydration,automaticHydrationThreshold-250);
 const drink=step(eager,lazy,600,f.ids);
 for(const id of f.ids){assert.equal(drink.reports[id].automaticWaterMinutes,1);assert.equal(drink.reports[id].paid,15);}
 const manual=fixture(540,{hydration:false,needsHydration:automaticHydrationThreshold-1}),
  a=labFor(manual,false),b=labFor(manual,true);
 assert.equal(step(a,b,555,manual.ids).metrics.quietWork.deferredSlices,manual.ids.length);
});
test('quiet work does not cross midnight, and wage or physiology descriptor changes reconcile previous effects',()=>{
 const f=fixture(1395,{duration:90}),eager=labFor(f,false),lazy=labFor(f,true);
 assert.equal(step(eager,lazy,1410,f.ids).metrics.quietWork.deferredSlices,f.ids.length);
 const descriptor=minuteActivities.work,wage=descriptor.incomeCents,energy=descriptor.energy;
 try{
  descriptor.incomeCents='901';descriptor.energy=energy-1;
  const y=step(eager,lazy,1425,f.ids);assert.equal(y.metrics.quietWork.settlements,f.ids.length);
  assert.equal(y.metrics.quietWork.deferredSlices,0);
  const midnight=step(eager,lazy,1440,f.ids);
  for(const id of f.ids)assert.equal(midnight.reports[id].ledger['daily.housing'],'-1200');
  for(const t of [1455,1470,1485,1500]){
   const next=step(eager,lazy,t,f.ids);
   for(const id of f.ids)assert.equal(next.reports[id].ledger['daily.housing'],undefined);
  }
 }finally{descriptor.incomeCents=wage;descriptor.energy=energy;}
});
test('late compact payroll overflow preserves every anchor, already-paid balance and indexed social state',()=>{
 const f=fixture(540,{rich:true}),lab=labFor(f,true),first=lab.advanceIndexedSocial(555);
 assert.equal(first.metrics.quietWork.deferredSlices,f.ids.length);
 assert.equal(lab.readActor('f').moneyCents,maxMoneyCents);
 const before=lab.inspectRepresentations(),social=lab.socialView();
 assert.throws(()=>lab.advanceIndexedSocial(570),{code:'MONEY_OVERFLOW'});
 assert.deepEqual(lab.inspectRepresentations(),before);assert.deepEqual(lab.socialView(),social);
 assert.equal(lab.readActor('f').timeline.minute,555);
});
test('quiet work descriptors conservatively reject skill practice, cost, unsupported location and exotic wage data',()=>{
 const base=minuteActivities.work;assert(quietWorkDescriptor(base));
 for(const bad of [{...base,skill:'coding'},{...base,costCents:'1'},{...base,place:'park'},
  {...base,incomeCents:'-1'},{...base,incomeCents:'0'},{...base,incomeCents:'01'},
  {...base,energy:Infinity},{...base,get incomeCents(){throw new Error('getter');}}])
  assert.equal(quietWorkDescriptor(bad),null);
 assert.throws(()=>createHybridTransitionLab({deferQuietWork:true}),/INVALID_QUIET_WORK_MODE/);
});
test('paired paid anchor audit isolates work cost above quiet sleep and verifies canonical replay',()=>{
 const r=compareIndexedSocial({npcs:10,pairs:1,repeats:1,deferQuietSleep:true,deferQuietWork:true});
 assert.equal(r.baseMode,'deferred');assert.equal(r.headMode,'deferred-work');
 assert.deepEqual(r.detailedMetrics.quietSleep,r.mixedMetrics.quietSleep);
 assert(r.mixedMetrics.quietWork.deferredSlices>0&&r.mixedMetrics.quietWork.settlements>0);
 assert(r.mixedMetrics.frontierDispatches<r.detailedMetrics.frontierDispatches);
 assert(r.learningErrors.maxSkillError<1e-8);
 const replay=verifyIndexedSocialReplay({npcs:10,days:2,deferQuietSleep:true,deferQuietWork:true});
 assert.equal(replay.boundaries,192);assert.equal(replay.actorMinutes,28800);assert(replay.quietWork.deferredSlices>0);
 assert(replay.maxSkillError<=.5);
});

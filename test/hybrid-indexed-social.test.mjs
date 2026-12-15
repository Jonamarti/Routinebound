import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createNpcSpatialIndex,npcSpatialAnchor} from '../web/application/npc-spatial-index.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {npcActor,activePopulationIds,replaceNpcActor} from '../web/application/minute-population.mjs';
import {npcSocialSessions,npcSocialHistories} from '../web/domain/npc-social-state.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {skillKeys} from '../web/domain/learning.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const createLab=world=>{const lab=createHybridTransitionLab({learningMode:'reduced'});lab.enableIndexedSocial(world);return lab;};
const plan=(minute,ids,detailed=['m','f'])=>({minute,lod0:['p'],lod1:ids.filter(id=>detailed.includes(id)),
 lod2:[],lod3:ids.filter(id=>!detailed.includes(id)),lod4:[]});
const ledger=entries=>{const sums={};for(const e of entries)sums[e.reason]=(BigInt(sums[e.reason]??'0')+BigInt(e.deltaCents)).toString();return sums;};
const common=({skills,memory,automaticHydration,...rest})=>rest;
function compareBoundary(lab,out,r){
 const world=r.state,ids=activePopulationIds(world.population),view=lab.socialView();
 assert.equal(view.minute,world.timeline.minute);
 assert.deepEqual(view.policy,world.npcSocial);assert.deepEqual(view.relationships,world.relationships);
 assert.deepEqual(out.started,npcSocialSessions(world.npcSocial));
 assert.deepEqual(out.completed,r.npcEncountersCompleted??[]);
 const actual=lab.indexedContacts(world,npcIdentity('p').home);
 assert.deepEqual(actual,localNpcContacts(world).map(({name,...c})=>c));
 let maxSkillError=0,maxMemoryError=0;
 for(const id of ids){
  const a=lab.readActor(id),b=npcActor(world,id),report=out.reports[id],expected=r.npcReports[id];
  assert.deepEqual(common(a),common(b),'actor '+id+' minute '+view.minute);
  for(const k of skillKeys){
   maxSkillError=Math.max(maxSkillError,Math.abs(a.skills[k]-b.skills[k]));
   maxMemoryError=Math.max(maxMemoryError,Math.abs(a.memory[k]-b.memory[k]));
  }
  assert.equal(report.elapsed,expected.elapsed);assert.equal(report.paid,expected.paid);
  assert.deepEqual(report.activityMinutes,expected.activityMinutes);assert.deepEqual(report.ledger,ledger(expected.receipts));
  assert.equal(report.walkedMeters,expected.walkedMeters);assert.equal(report.agendaDecisions,expected.decisions.length);
  assert.equal(report.automaticWaterMinutes,expected.automaticWaterMinutes??0);
 }
 assert(maxSkillError<=.5&&maxMemoryError<=.5);
 return {maxSkillError,maxMemoryError};
}
test('indexed mixed NPCs negotiate two shared conversations, pin both sides, then record reciprocal history only on completion',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('social'));
 let world=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200});
 world=run(world,{type:'neighborhood.enable'}).state;
 for(const id of activePopulationIds(world.population)){
  const a=world.population.actors[id];a.place='park';a.mobility.position={node:'park'};a.week=structuredClone(week);
 }
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 const ids=activePopulationIds(world.population),lab=createLab(world),initial=lab.socialView();
 lab.applyDetailPlan(plan(1200,ids,['m']));
 const first=lab.advanceIndexedSocial(1215),r=benchmarkAdvance(world,15);compareBoundary(lab,first,r);
 assert.equal(first.started.length,2);assert.equal(first.promotions.length,3);
 assert.deepEqual(lab.socialView().relationships,initial.relationships);
 assert.equal(npcSocialHistories(lab.socialView().policy).length,0);
 const pinned=lab.applyDetailPlan(plan(1215,ids,[]));
 assert.equal(pinned.lod1.length,4);assert.equal(pinned.blocked.length,4);
 assert.throws(()=>lab.demote(first.started[0].participants[0]),/HYBRID_DEMOTION_BLOCKED/);
 const second=lab.advanceIndexedSocial(1230),done=benchmarkAdvance(r.state,15);compareBoundary(lab,second,done);
 assert.equal(second.completed.length,2);assert.equal(second.started.length,0);
 assert.equal(npcSocialHistories(lab.socialView().policy).length,2);
 assert.equal(Object.keys(lab.socialView().relationships.edges).length,8);
 assert.equal(lab.applyDetailPlan(plan(1230,ids,[])).lod3.length,4);
 assert.throws(()=>lab.advanceHybrid(1245),/HYBRID_INDEXED_SOCIAL_REQUIRED/);
});
test('spatial staged queries and arrivals roll back when a shared boundary cannot commit',()=>{
 const a=createMinuteGame({profile:'learning',walking:true,minute:0});
 const traveler=run(a,{type:'activity.start',id:'travel',destination:'work'}).state;
 const index=createNpcSpatialIndex(0,[npcSpatialAnchor('m',traveler,0)]);
 const end=traveler.timeline.activity.end,arrived=run(traveler,{type:'advance',minutes:end}).state;
 const before=index.metrics();
 assert.throws(()=>index.reconcile(end,[npcSpatialAnchor('m',arrived,0)],()=>{
  assert.equal(index.query(arrived,npcIdentity('p').home).length,1);
  throw new Error('failed reservation');
 }),/failed reservation/);
 assert.equal(index.minute,0);assert.equal(index.nextArrival,end);assert.deepEqual(index.metrics(),before);
 assert.deepEqual(index.query(traveler,npcIdentity('p').home).map(x=>x.id),['m']);
 index.reconcile(end,[npcSpatialAnchor('m',arrived,0)]);
 assert.equal(index.nextArrival,null);
});
test('failed mixed detailed advance cannot commit other residents, social state or spatial clock',()=>{
 let world=createMinuteGame({profile:'learning',walking:true,population:true,minute:540});
 let rich=npcActor(world,'m');rich.place='work';rich.mobility.position={node:'work'};
 rich=run(rich,{type:'activity.start',id:'work',duration:60}).state;rich.moneyCents=maxMoneyCents;
 world.population=replaceNpcActor(world.population,'m',rich);
 world=run(world,{type:'npcSocial.configure',enabled:true}).state;
 const lab=createLab(world),ids=activePopulationIds(world.population);
 lab.applyDetailPlan(plan(540,ids,['m']));
 const before=lab.inspectRepresentations(),social=lab.socialView();
 assert.throws(()=>lab.advanceIndexedSocial(555),/HYBRID_DETAIL_ADVANCE_FAILED:m:MONEY_OVERFLOW/);
 assert.deepEqual(lab.inspectRepresentations(),before);assert.deepEqual(lab.socialView(),social);
 assert.throws(()=>lab.advanceIndexedSocial(556),/INVALID_HYBRID_SOCIAL_WINDOW/);
});
test('100 real mixed residents reproduce one social day with canonical encounters and sparse relationship histories',()=>{
 let world=benchmarkWorld({npcs:100,social:true,studentJobs:true});
 const ids=activePopulationIds(world.population),lab=createLab(world),initial=structuredClone(world);
 lab.applyDetailPlan(plan(0,ids));
 let completed=0,started=0,promotions=0,changes=0,consentChecks=0,candidateChecks=0,maxSkillError=0,maxMemoryError=0,compactActorMinutes=0;
 for(let t=15;t<=1440;t+=15){
  const out=lab.advanceIndexedSocial(t),r=benchmarkAdvance(world,15),errors=compareBoundary(lab,out,r);
  completed+=out.completed.length;started+=out.started.length;promotions+=out.promotions.length;
  changes+=out.socialMetrics.geometryChanges;consentChecks+=out.socialMetrics.consentChecks;candidateChecks+=out.socialMetrics.candidateChecks;
  maxSkillError=Math.max(maxSkillError,errors.maxSkillError);maxMemoryError=Math.max(maxMemoryError,errors.maxMemoryError);
  compactActorMinutes+=out.metrics.compactCount*15;
  world=r.state;lab.applyDetailPlan(plan(t,ids));
 }
 const view=lab.socialView();assert(completed>0&&promotions>0&&compactActorMinutes>0);assert.equal(lab.size,100);
 assert.equal(view.spatial.replaced,changes);assert(consentChecks<9600);
 assert.equal(initial.timeline.minute,0);assert(validateMinuteGame(world));
 console.log('HYBRID_INDEXED_SOCIAL '+JSON.stringify({npcs:100,minutes:1440,observations:96,started,completed,promotions,changes,consentChecks,candidateChecks,
  compactActorMinutes,maxSkillError,maxMemoryError,relationshipEdges:Object.keys(view.relationships.edges).length,spatial:view.spatial,
  scope:'experimental NPC-only shared encounters; fixed 15-minute boundaries and scripted detail requests; no player integration or performance claim'}));
});

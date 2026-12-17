import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {npcActor,activePopulationIds} from '../web/application/minute-population.mjs';
import {npcSocialSessions,npcSocialHistories} from '../web/domain/npc-social-state.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {skillKeys} from '../web/domain/learning.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const ledger=entries=>{const out={};for(const e of entries)out[e.reason]=(BigInt(out[e.reason]??'0')+BigInt(e.deltaCents)).toString();return out;};
const common=({skills,memory,automaticHydration,...rest})=>rest;
function makeLab(world){
 const lab=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep:true,reuseDetailedDrafts:true});
 lab.enableIndexedSocial(world);const ids=activePopulationIds(world.population);
 lab.applyDetailPlan({minute:world.timeline.minute,lod0:['p'],lod1:ids.slice(0,1),lod2:[],lod3:ids.slice(1),lod4:[]});
 return lab;
}
function compare(lab,r){
 const out=lab.advanceIndexedBoundary(r),world=r.state,ids=activePopulationIds(world.population),view=lab.socialView();
 assert.equal(out.minute,world.timeline.minute);assert.equal(view.minute,world.timeline.minute);
 assert.deepEqual(view.policy,world.npcSocial);assert.deepEqual(view.relationships,world.relationships);
 assert.deepEqual(out.completed,r.npcEncountersCompleted??[]);
 const newSessions=r.elapsed?npcSocialSessions(world.npcSocial).filter(s=>s.start===world.timeline.minute):[];
 assert.deepEqual(out.started,newSessions);
 assert.deepEqual(lab.indexedContacts(world,npcIdentity('p').home),localNpcContacts(world).map(({name,...c})=>c));
 for(const id of ids){
  const a=lab.readActor(id),b=npcActor(world,id);
  assert.deepEqual(common(a),common(b),'actor '+id+' minute '+out.minute);
  for(const k of skillKeys){
   assert(Math.abs(a.skills[k]-b.skills[k])<=.5);
   assert(Math.abs(a.memory[k]-b.memory[k])<=.5);
  }
  if(r.elapsed){
   const report=out.reports[id],expected=r.npcReports[id];
   assert.equal(report.elapsed,expected.elapsed);assert.equal(report.paid,expected.paid);
   assert.deepEqual(report.activityMinutes,expected.activityMinutes);assert.deepEqual(report.ledger,ledger(expected.receipts));
   assert.equal(report.walkedMeters,expected.walkedMeters);assert.equal(report.agendaDecisions,expected.decisions.length);
   assert.equal(report.automaticWaterMinutes,expected.automaticWaterMinutes??0);
  }else assert.deepEqual(out.reports,{});
 }
 return out;
}
test('real short player activity advances only its effective prefix at 4/10/100 NPC',()=>{
 for(const npcs of [4,10,100]){
  let s=benchmarkWorld({npcs,social:true,studentJobs:npcs===100});
  s=run(s,{type:'activity.start',id:'rest',duration:5}).state;
  const lab=makeLab(s),before=structuredClone(s);
  const r=run(s,{type:'advance',minutes:17});
  assert.equal(r.elapsed,5);const first=compare(lab,r);assert.deepEqual(first.started,[]);
  assert.deepEqual(s,before);
  const next=run(loadMinuteGame(JSON.stringify(r.state)),{type:'routine.advance',minutes:10});
  assert.equal(next.state.timeline.minute,15);compare(lab,next);
 }
});
test('partial NPC reservations remain pinned and history is settled only once at actual completion',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const id of activePopulationIds(s.population)){
  const a=s.population.actors[id];a.place='park';a.mobility.position={node:'park'};a.week=weekOf('social');
 }
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const lab=makeLab(s),r=run(s,{type:'routine.advance',minutes:15}),first=compare(lab,r);
 assert.equal(first.started.length,2);const active=lab.socialView().reserved;
 assert.equal(active.length,4);let world=r.state,completed=0;
 for(const minutes of [3,2,5,5]){
  const next=run(world,{type:'routine.advance',minutes}),out=compare(lab,next);world=next.state;
  completed+=out.completed.length;
  if(world.timeline.minute===1218){
   assert.deepEqual(lab.socialView().reserved,active);
   assert.equal(npcSocialHistories(lab.socialView().policy).length,0);
   assert.throws(()=>lab.demote(active[0]),/HYBRID_DEMOTION_BLOCKED/);
  }
 }
 assert.equal(completed,2);assert.equal(npcSocialHistories(lab.socialView().policy).length,2);
 assert.equal(lab.socialView().reserved.length,0);
});
test('actual player invitation precedes NPC matching, zero-time pause is neutral and acceptance is unsupported',()=>{
 let s=createMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week:weekOf('rest')});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const id of activePopulationIds(s.population)){
  const a=s.population.actors[id];// NPC-to-NPC matching needs at least one scheduled social initiator.
  // Alex remains on rest, allowing a real competing player invitation.
  a.place='park';a.mobility.position={node:'park'};a.week=weekOf('social');
 }
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const control=run(s,{type:'routine.advance',minutes:15});
 assert(npcSocialSessions(control.state.npcSocial).length>0);
 const lab=makeLab(s),enabled=run(s,{type:'initiative.configure',enabled:true}).state;
 const offer=run(enabled,{type:'routine.advance',minutes:15});
 assert.equal(offer.code,'INVITATION_PENDING');assert.equal(offer.elapsed,15);
 assert.deepEqual(compare(lab,offer).started,[]);
 const before=lab.inspectRepresentations(),view=lab.socialView();
 const paused=run(offer.state,{type:'routine.advance',minutes:15});
 assert.equal(paused.elapsed,0);assert.deepEqual(lab.advanceIndexedBoundary(paused).reports,{});
 assert.deepEqual(lab.inspectRepresentations(),before);assert.deepEqual(lab.socialView(),view);
 const accepted=run(offer.state,{type:'initiative.respond',accept:true});
 assert.throws(()=>lab.advanceIndexedBoundary(accepted),{code:'HYBRID_PLAYER_ENCOUNTER_UNSUPPORTED'});
 assert.deepEqual(lab.inspectRepresentations(),before);assert.deepEqual(lab.socialView(),view);
 const declined=run(offer.state,{type:'initiative.respond',accept:false});
 assert.deepEqual(lab.advanceIndexedBoundary(declined).reports,{});
 compare(lab,run(declined.state,{type:'routine.advance',minutes:15}));
});
test('real player event stops the shadow clock and zero-minute retries cannot mutate it',()=>{
 let s=createMinuteGame({profile:'full',minute:600,place:'school',walking:true,population:true});
 for(const type of ['neighborhood.enable','neighborhood.generate'])s=run(s,{type}).state;
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 s.skills.coding=4.99;s.memory.coding=4.99;
 s=run(s,{type:'activity.start',id:'study',duration:60}).state;
 const lab=makeLab(s),r=run(s,{type:'advance',minutes:15});
 assert.equal(r.code,'EVENT_PENDING');assert(r.elapsed>0&&r.elapsed<=15);compare(lab,r);
 const before=lab.inspectRepresentations(),view=lab.socialView();
 const stopped=run(loadMinuteGame(JSON.stringify(r.state)),{type:'routine.advance',minutes:17});
 assert.equal(stopped.elapsed,0);assert.deepEqual(lab.advanceIndexedBoundary(stopped).reports,{});
 assert.deepEqual(lab.inspectRepresentations(),before);assert.deepEqual(lab.socialView(),view);
 for(const bad of [{...stopped,ok:false},{...stopped,elapsed:1},{...stopped,elapsed:16,state:{timeline:{minute:view.minute+16}}}]){
  assert.throws(()=>lab.advanceIndexedBoundary(bad));assert.deepEqual(lab.inspectRepresentations(),before);assert.deepEqual(lab.socialView(),view);
 }
});
test('partial boundaries materialize deferred quiet sleep before advancing and preserve canonical ledgers',()=>{
 let world=benchmarkWorld({npcs:10,social:true});
 const lab=makeLab(world);
 for(const minutes of [15,15,5,10,3,12]){
  const r=run(world,{type:'routine.advance',minutes}),out=compare(lab,r);world=r.state;
  if(world.timeline.minute===30)assert(out.metrics.quietSleep.pending>0);
  if(world.timeline.minute===35)assert(out.metrics.quietSleep.settlements>0);
 }
 assert.equal(lab.socialView().minute,60);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {npcActor,activePopulationIds} from '../web/application/minute-population.mjs';
import {npcSocialSessions} from '../web/domain/npc-social-state.mjs';
import {skillKeys} from '../web/domain/learning.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const common=({skills,memory,automaticHydration,...rest})=>rest;
const player=({population,...rest})=>rest;
const reload=s=>loadMinuteGame(JSON.stringify(s));
function fixture({place='park',minute=1200,id='rest',profile='learning'}={}){
 let s=createMinuteGame({profile,walking:true,population:true,place,minute,week:weekOf(id)});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){
  n.place=place;n.mobility.position={node:place};n.week=weekOf(id);
 }
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}
function makeLab(s){
 const l=createHybridTransitionLab({learningMode:'reduced',deferQuietSleep:true,reuseDetailedDrafts:true});
 l.enableIndexedSocial(s);const ids=activePopulationIds(s.population);
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:ids,lod4:[]});
 return l;
}
function compare(l,s){
 const v=l.socialView();
 assert.equal(v.minute,s.timeline.minute);assert.deepEqual(v.policy,s.npcSocial);assert.deepEqual(v.relationships,s.relationships);
 assert.deepEqual(l.playerEncounterView(),s.encounters??{active:null,history:{}});
 for(const id of activePopulationIds(s.population)){
  const a=l.readActor(id),b=npcActor(s,id);assert.deepEqual(common(a),common(b),'actor '+id);
  for(const k of skillKeys){assert(Math.abs(a.skills[k]-b.skills[k])<=.5);assert(Math.abs(a.memory[k]-b.memory[k])<=.5);}
 }
}
function command(l,s,c){
 const r=run(s,c),x=l.applyIndexedPlayerCommand(s,c);
 assert(x.ok,x.code+': '+x.error);assert.equal(x.elapsed,0);assert.deepEqual(player(x.state),player(r.state));
 assert.deepEqual(x.encounterCompleted??null,r.encounterCompleted??null);compare(l,r.state);return {r,x};
}
function advance(l,s,minutes){
 const r=run(s,{type:'routine.advance',minutes}),x=l.advanceIndexedBoundary(r);compare(l,r.state);
 assert.deepEqual(x.encounterCompleted??null,r.encounterCompleted??null);
 assert.deepEqual(x.completed,r.npcEncountersCompleted??[]);
 for(const id of activePopulationIds(s.population)){
  const a=x.reports[id],b=r.npcReports[id];assert.equal(a.elapsed,b.elapsed);assert.equal(a.paid,b.paid);
  assert.deepEqual(a.activityMinutes,b.activityMinutes);
  const detailed=x.detailedReports[id];if(detailed)assert.deepEqual(detailed.secondaryMinutes??{},b.secondaryMinutes??{});
 }
 return {r,x};
}
test('direct encounter promotes a compact partner, remains pinned across prefixes and settles once',()=>{
 let s=fixture(),l=makeLab(s);
 const {r,x}=command(l,s,{type:'encounter.start',npcId:'m',duration:10});
 assert.deepEqual(x.promotions,['m']);assert(l.view('m').pinned);s=r.state;
 assert.throws(()=>l.demote('m'),/HYBRID_DEMOTION_BLOCKED/);
 s=advance(l,s,3).r.state;assert.equal(l.playerEncounterView().history.m,undefined);
 s=advance(l,reload(s),7).r.state;assert.equal(s.encounters.history.m.minutes,10);assert(!l.view('m').pinned);
 const stale=l.inspectRepresentations();assert.throws(()=>l.advanceIndexedBoundary({...r,elapsed:0}));assert.deepEqual(l.inspectRepresentations(),stale);
});
test('real initiative acceptance and cancellation use the same zero-time commands; refusal has no contact',()=>{
 let s=fixture(),l=makeLab(s);
 s=run(s,{type:'initiative.configure',enabled:true}).state;
 const offer=run(s,{type:'routine.advance',minutes:15});assert.equal(offer.code,'INVITATION_PENDING');
 l.advanceIndexedBoundary(offer);compare(l,offer.state);
 const accepted=command(l,offer.state,{type:'initiative.respond',accept:true});
 assert.equal(accepted.x.promotions.length,1);s=advance(l,accepted.r.state,3).r.state;
 const ended=command(l,s,{type:'encounter.cancel'}).r.state;
 assert.equal(ended.encounters.history[offer.state.initiative.pending.npcId].minutes,3);
 const second=makeLab(fixture()),base=run(fixture(),{type:'initiative.configure',enabled:true}).state;
 const another=run(base,{type:'routine.advance',minutes:15});second.advanceIndexedBoundary(another);
 const declined=command(second,another.state,{type:'initiative.respond',accept:false});
 assert.deepEqual(declined.x.promotions,[]);assert.deepEqual(second.playerEncounterView().history,{});
});
test('secondary conversation preserves paid work, primary activity, and release at cancellation',()=>{
 let s=fixture({place:'work',minute:540,id:'work'}),l=makeLab(s);
 s=run(s,{type:'activity.start',id:'work',duration:60}).state;
 s=advance(l,s,1).r.state;
 const started=command(l,s,{type:'encounter.start',npcId:'m',duration:10,mode:'secondary'});s=started.r.state;
 const part=advance(l,s,3);s=part.r.state;
 assert.equal(part.x.reports.m.paid,3);assert.equal(part.x.detailedReports.m.secondaryMinutes.conversation,3);
 s=command(l,s,{type:'secondary.cancel'}).r.state;
 assert.equal(s.encounters.history.m.minutes,3);assert.equal(npcActor(s,'m').timeline.activity.id,'work');
 assert.equal(npcActor(s,'m').timeline.activity.secondary,undefined);assert(!l.view('m').pinned);
});
test('rejected authorization and forged player prefix cannot publish registry, history or index',()=>{
 let s=fixture(),l=makeLab(s),before=l.inspectRepresentations(),view=l.socialView();
 const bad=l.applyIndexedPlayerCommand(s,{type:'encounter.start',npcId:'missing',duration:10});
 assert.equal(bad.ok,false);assert.equal(bad.code,'UNKNOWN_NPC');assert.deepEqual(l.inspectRepresentations(),before);assert.deepEqual(l.socialView(),view);
 s=command(l,s,{type:'encounter.start',npcId:'m',duration:10}).r.state;
 const real=run(s,{type:'routine.advance',minutes:3});before=l.inspectRepresentations();view=l.socialView();
 assert.throws(()=>l.advanceIndexedBoundary({...real,activityMinutes:{rest:3}}),{code:'HYBRID_PLAYER_TIME_CONSERVATION'});
 assert.deepEqual(l.inspectRepresentations(),before);assert.deepEqual(l.socialView(),view);
 assert.equal(l.playerEncounterView().active.npcId,'m');compare(l,s);
 l.advanceIndexedBoundary(real);compare(l,real.state);
});

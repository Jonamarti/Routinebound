import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {npcSocialSessions} from '../web/domain/npc-social-state.mjs';
import {skillKeys} from '../web/domain/learning.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const player=({population,...rest})=>rest;
const common=({skills,memory,...rest})=>rest;
const ledger=receipts=>{const out={};for(const r of receipts)out[r.reason]=(BigInt(out[r.reason]??'0')+BigInt(r.deltaCents)).toString();return out;};
function fixture({place='park',minute=1200,id='rest',profile='learning'}={}){
 let s=createMinuteGame({profile,walking:true,population:true,place,minute,week:weekOf(id)});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place=place;n.mobility.position={node:place};n.week=weekOf(id);}
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}
function makeLab(s){
 const l=createHybridPlayerTransactionLab(s,{deferQuietSleep:true,reuseDetailedDrafts:true});
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 return l;
}
function compare(l,s){
 const a=l.snapshot();assert.deepEqual(player(a),player(s));
 for(const id of activePopulationIds(s.population)){
  const x=npcActor(a,id),y=npcActor(s,id);assert.deepEqual(common(x),common(y),'actor '+id);
  for(const k of skillKeys){assert(Math.abs(x.skills[k]-y.skills[k])<=.5);assert(Math.abs(x.memory[k]-y.memory[k])<=.5);}
 }
}
function step(l,s,c){
 const r=run(s,c),x=l.execute(c);assert(x.ok,x.code);assert.equal(x.code,r.code);
 assert.equal(x.elapsed,r.elapsed);assert.equal(x.paid,r.paid);assert.deepEqual(x.receipts,r.receipts);
 assert.deepEqual(x.activityMinutes,r.activityMinutes);
 assert.deepEqual(x.secondaryMinutes??{},r.secondaryMinutes??{});
 assert.deepEqual(x.encounterCompleted??null,r.encounterCompleted??null);
 assert.deepEqual(x.npcEncountersCompleted??[],r.npcEncountersCompleted??[]);
 assert.deepEqual(x.state,l.snapshot());compare(l,r.state);
 if(r.elapsed)for(const id of activePopulationIds(s.population)){
  const p=x.populationAdvance.reports[id],q=r.npcReports[id];
  assert.equal(p.elapsed,q.elapsed);assert.equal(p.paid,q.paid);
  assert.deepEqual(p.activityMinutes,q.activityMinutes);assert.deepEqual(p.ledger,ledger(q.receipts));
 }
 return {s:r.state,x};
}
const checkpoint=l=>({world:l.snapshot(),registry:l.inspectRepresentations(),social:l.socialView(),encounters:l.playerEncounterView()});
function rollback(l,c){
 const before=checkpoint(l);
 assert.throws(()=>l.execute(c,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(l),before);
}

test('owned player and NPC reservations publish together; late failure and retry do not duplicate either history',()=>{
 let s=fixture();
 for(const id of activePopulationIds(s.population))if(id!=='m')s.population.actors[id].week=weekOf('social');
 const l=makeLab(s);
 s=step(l,s,{type:'routine.advance',minutes:10}).s;
 const start={type:'encounter.start',npcId:'m',duration:15};
 rollback(l,start);s=step(l,s,start).s;
 const match={type:'routine.advance',minutes:5};
 rollback(l,match);s=step(l,s,match).s;
 const pair=npcSocialSessions(s.npcSocial)[0];assert(pair);assert(!pair.participants.includes('m'));
 assert.deepEqual(new Set(l.socialView().reserved),new Set(['m',...pair.participants]));
 const finish={type:'routine.advance',minutes:10};
 rollback(l,finish);const done=step(l,s,finish);
 assert.equal(done.s.encounters.history.m.minutes,15);assert.equal(done.s.encounters.history.m.sessions,1);
 assert.deepEqual(done.x.npcEncountersCompleted,[{...pair,minutes:10}]);
 assert.deepEqual(l.socialView().reserved,[]);
});

test('paid secondary contact preserves both wallets and independent cancellation; returned snapshots are detached',()=>{
 let s=fixture({place:'work',minute:540,id:'work'}),l=makeLab(s);
 s=step(l,s,{type:'activity.start',id:'work',duration:60}).s;
 s=step(l,s,{type:'routine.advance',minutes:1}).s;
 s=step(l,s,{type:'encounter.start',npcId:'m',duration:10,mode:'secondary'}).s;
 const part={type:'routine.advance',minutes:3};
 rollback(l,part);const paid=step(l,s,part);s=paid.s;
 assert.equal(paid.x.paid,3);assert.equal(paid.x.populationAdvance.reports.m.paid,3);
 assert.equal(BigInt(paid.x.state.moneyCents)-45015n,45n);
 const cancel={type:'secondary.cancel'};rollback(l,cancel);const stopped=step(l,s,cancel);
 assert.equal(stopped.s.timeline.activity.id,'work');assert.equal(stopped.s.encounters.history.m.minutes,3);
 assert(!l.view('m').pinned);
 const before=checkpoint(l);stopped.x.state.moneyCents='0';stopped.x.state.population.actors.m.moneyCents='0';
 stopped.x.state.encounters.history.m.minutes=999;
 assert.deepEqual(checkpoint(l),before);
});

test('spatial anchor changes, clock and expiry metrics roll back together before a real travel boundary',()=>{
 let s=fixture({minute:540});
 s.population.actors.m.week=weekOf('work');
 const l=makeLab(s),c={type:'routine.advance',minutes:15};
 const before=l.socialView();rollback(l,c);
 const moved=step(l,s,c);assert(moved.x.populationAdvance.socialMetrics.geometryChanges>0);
 assert(l.socialView().spatial.replaced>before.spatial.replaced);
 assert.equal(l.socialView().minute,555);
});

test('owned player event stops time, rejection is neutral and unsupported requests are identified before staging',()=>{
 let s=fixture({place:'school',minute:600,id:'study',profile:'full'});
 s.skills.coding=4.99;s.memory.coding=4.99;
 const l=makeLab(s);
 s=step(l,s,{type:'activity.start',id:'study',duration:60}).s;
 const start={type:'advance',minutes:15};rollback(l,start);
 const event=step(l,s,start);s=event.s;assert.equal(event.x.code,'EVENT_PENDING');assert(event.x.elapsed>0&&event.x.elapsed<15);
 const before=checkpoint(l);
 const paused=step(l,s,{type:'routine.advance',minutes:1});assert.equal(paused.x.elapsed,0);assert.deepEqual(checkpoint(l),before);
 for(const command of [{type:'hydration.configure',enabled:true},{type:'neighborhood.expandScale',target:250}]){
  const r=l.execute(command);assert.equal(r.ok,false);assert.equal(r.unsupported,true);assert.deepEqual(checkpoint(l),before);
 }
 const rejected=l.execute({type:'encounter.start',npcId:'missing',duration:5});assert.equal(rejected.ok,false);assert(!rejected.unsupported);
 assert.deepEqual(checkpoint(l),before);
 const resolve={type:'event.resolve',accept:true};rollback(l,resolve);const done=step(l,s,resolve);
 assert.equal(done.s.event,null);assert(BigInt(done.s.moneyCents)<BigInt(s.moneyCents));assert.equal(done.x.elapsed,0);
});

test('one multi-boundary transaction conserves wages and contact across an injected late failure',()=>{
 let s=fixture({place:'work',minute:540,id:'work'}),l=makeLab(s);
 s=step(l,s,{type:'activity.start',id:'work',duration:60}).s;
 s=step(l,s,{type:'routine.advance',minutes:1}).s;
 s=step(l,s,{type:'encounter.start',npcId:'m',duration:10,mode:'secondary'}).s;
 const c={type:'routine.advance',minutes:45};
 rollback(l,c);const done=step(l,s,c);
 assert.equal(done.x.elapsed,45);assert.equal(done.x.paid,45);
 assert.equal(done.x.populationAdvance.metrics.boundaryCount,4);
 assert.equal(done.x.populationAdvance.reports.m.paid,45);
 assert.equal(done.s.encounters.history.m.minutes,10);assert.equal(done.s.encounters.history.m.sessions,1);
 assert.equal(done.x.encounterCompleted.minute,551);
 assert.equal(BigInt(done.s.moneyCents)-BigInt(s.moneyCents),675n);
});

test('multi-boundary advance respects the real end of a manual activity',()=>{
 let s=fixture(),l=makeLab(s);
 s=step(l,s,{type:'activity.start',id:'rest',duration:17}).s;
 const c={type:'advance',minutes:60};rollback(l,c);
 const done=step(l,s,c);
 assert.equal(done.x.elapsed,17);assert.equal(done.x.code,'ACTIVITY_COMPLETE');
 assert.equal(done.s.timeline.minute,1217);assert.equal(done.s.timeline.activity,null);
 assert.equal(done.x.populationAdvance.metrics.boundaryCount,2);
});

function initiativeFixture(){
 const s=fixture();
 for(const id of activePopulationIds(s.population))s.population.actors[id].week=weekOf('social');
 return s;
}
test('real initiative preempts competing matching, pauses a bulk advance and accepts atomically',()=>{
 let s=initiativeFixture(),l=makeLab(s);
 s=step(l,s,{type:'initiative.configure',enabled:true}).s;
 const jump={type:'routine.advance',minutes:45};
 rollback(l,jump);const invited=step(l,s,jump);s=invited.s;
 assert.equal(invited.x.code,'INVITATION_PENDING');assert.equal(invited.x.elapsed,15);
 assert.equal(npcSocialSessions(s.npcSocial).length,0);
 assert.deepEqual(invited.x.populationAdvance.started,[]);
 const offer=s.initiative.pending;assert(offer);
 const before=checkpoint(l);const paused=step(l,s,jump);
 assert.equal(paused.x.elapsed,0);assert.deepEqual(checkpoint(l),before);
 const respond={type:'initiative.respond',accept:true};rollback(l,respond);
 s=step(l,s,respond).s;assert(l.view(offer.npcId).pinned);assert.equal(s.initiative.pending,null);
 const finish=step(l,s,{type:'routine.advance',minutes:30});
 assert.equal(finish.s.encounters.history[offer.npcId].minutes,offer.duration);
 assert.equal(finish.s.encounters.history[offer.npcId].sessions,1);
});

test('declining a real initiative does not invent contact and subsequent NPC matching still occurs',()=>{
 let s=initiativeFixture(),l=makeLab(s);
 s=step(l,s,{type:'initiative.configure',enabled:true}).s;
 s=step(l,s,{type:'routine.advance',minutes:30}).s;
 assert(s.initiative.pending);
 const decline={type:'initiative.respond',accept:false};rollback(l,decline);
 s=step(l,s,decline).s;
 assert.equal(s.initiative.pending,null);assert.deepEqual(l.playerEncounterView().history,{});
 const next=step(l,s,{type:'routine.advance',minutes:15});
 assert(next.x.populationAdvance.started.length>0);
 assert.deepEqual(l.playerEncounterView().history,{});
});

test('discarding a multi-boundary fork restores spatial expiry and the original clock after real departures and arrivals',()=>{
 let s=fixture({minute:540});
 s.population.actors.m.week=weekOf('work');
 const l=makeLab(s),c={type:'routine.advance',minutes:60};
 rollback(l,c);const moved=step(l,s,c);
 assert.equal(moved.x.elapsed,60);assert.equal(moved.x.populationAdvance.metrics.boundaryCount,4);
 assert(moved.x.populationAdvance.socialMetrics.geometryChanges>=2);
 assert.equal(npcActor(moved.s,'m').place,'work');assert.equal(l.socialView().minute,600);
});

test('owned checkpoint exactly at a shared shift boundary settles both payrolls and one conversation',()=>{
 let s=fixture({place:'work',minute:540,id:'work'}),l=makeLab(s);
 s=step(l,s,{type:'activity.start',id:'work',duration:60}).s;
 s=step(l,s,{type:'advance',minutes:55}).s;
 assert.equal(s.timeline.minute,595);
 assert.equal(s.timeline.activity.end,600);
 assert.equal(npcActor(s,'m').timeline.activity.end,600);
 const before=checkpoint(l);
 const rejected=l.execute({type:'encounter.start',npcId:'m',duration:10,mode:'secondary'});
 assert.equal(rejected.ok,false);assert.equal(rejected.code,'NPC_NO_TIME');
 assert.deepEqual(checkpoint(l),before);
 s=step(l,s,{type:'encounter.start',npcId:'m',duration:5,mode:'secondary'}).s;
 s=step(l,s,{type:'advance',minutes:4}).s;
 assert.equal(s.timeline.minute,599);assert.deepEqual(s.encounters.history,{});
 const raw=JSON.stringify(l.snapshot());
 const restored=loadHybridPlayerTransactionLab(raw,{deferQuietSleep:true,reuseDetailedDrafts:true});
 const reloadedCanonical=loadMinuteGame(JSON.stringify(s));
 const last={type:'advance',minutes:1};
 const continuous=step(l,s,last),afterReload=step(restored,reloadedCanonical,last);
 assert.deepEqual(afterReload.s,continuous.s);assert.deepEqual(restored.snapshot(),l.snapshot());
 assert.equal(afterReload.x.paid,1);
 assert.equal(afterReload.x.populationAdvance.reports.m.paid,1);
 assert.equal(afterReload.s.timeline.minute,600);
 assert.equal(afterReload.s.timeline.activity,null);
 assert.equal(npcActor(afterReload.s,'m').timeline.activity,null);
 assert.deepEqual(afterReload.s.encounters.history.m,{sessions:1,minutes:5,lastMinute:600});
 assert(!restored.view('m').pinned);
});

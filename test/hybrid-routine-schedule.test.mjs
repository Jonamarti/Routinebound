import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createHybridPilotSession,hybridPilotSaveKey} from '../web/application/hybrid-pilot-session.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';

const monday=8640,weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const options={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,cacheOwnedValidation:true};
function run(s,c){const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;}
function fixture({place='home',week=weekOf('rest')}={}){
 let s=createMinuteGame({profile:'basic',walking:true,population:true,minute:monday-15,place,week});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place='home';n.mobility.position={node:'home'};n.week=weekOf('rest');}
 return run(s,{type:'npcSocial.configure',enabled:true}).state;
}
const preview=(s,type='routine.applyWeek',week=weekOf('water'))=>({type,week,expectedMinute:s.timeline.minute,expectedServedSlot:s.servedSlot,expectedWeek:structuredClone(s.week),...(type==='routine.scheduleWeek'?{name:'Semana nueva'}:{})});
const cancellation=q=>({type:'routine.cancelScheduledWeek',expectedAt:q.at,expectedCreatedAt:q.createdAt,expectedName:q.name,expectedWeek:structuredClone(q.week)});
const schedule=(s,week)=>preview(s,'routine.scheduleWeek',week);
const checkpoint=l=>({state:l.snapshot(),observation:l.observe(),registry:l.inspectRepresentations(),social:l.socialView(),bytes:l.saveCanonical()});
function compare(l,c){
 const before=l.snapshot(),expected=run(before,c),r=l.execute(c);
 assert(r.ok,r.code+': '+r.error);
 assert.deepEqual(r.state,expected.state);assert.deepEqual(l.snapshot(),expected.state);
 for(const key of ['elapsed','paid','receipts','activityMinutes','foodMovements','travelMeters','transitMinutes','code'])assert.deepEqual(r[key],expected[key],key);
 return r;
}
test('immediate application is a zero-time owned transaction and stale or faulted attempts do not publish',()=>{
 const l=createHybridPlayerTransactionLab(fixture(),options),before=checkpoint(l);
 const cmd=preview(before.state);
 assert.equal(l.execute({...cmd,expectedMinute:0}).code,'ROUTINE_PREVIEW_STALE');
 assert.deepEqual(checkpoint(l),before);
 assert.throws(()=>l.execute(cmd,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(l),before);
 const r=compare(l,cmd);assert.equal(r.elapsed,0);
 assert.deepEqual(r.state,{...before.state,week:cmd.week});
 assert.deepEqual(l.inspectRepresentations(),before.registry);
 const observed=l.executeObserved(preview(l.snapshot(),'routine.applyWeek',weekOf('sleep')));
 assert(observed.ok);assert(!Object.hasOwn(observed,'state'));assert(!Object.hasOwn(observed,'populationAdvance'));
 assert.deepEqual(observed.observation.player.week,weekOf('sleep'));
});
test('pending schedule can enter the owned hybrid, survive a checkpoint and cancel exactly',()=>{
 const s=fixture(),queued=run(s,schedule(s)).state;
 const l=createHybridPlayerTransactionLab(queued,options);
 assert.deepEqual(l.snapshot(),queued);
 const reopened=loadHybridPlayerTransactionLab(l.saveCanonical(),options);
 assert.deepEqual(reopened.snapshot(),queued);
 const before=checkpoint(reopened);
 assert.equal(reopened.execute(schedule(queued)).code,'ROUTINE_SCHEDULE_EXISTS');
 assert.equal(reopened.execute(preview(queued)).code,'ROUTINE_SCHEDULE_EXISTS');
 assert.equal(reopened.execute({...cancellation(queued.routineSchedule),expectedName:'Otra'}).code,'ROUTINE_PREVIEW_STALE');
 assert.throws(()=>reopened.execute(cancellation(queued.routineSchedule),{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(reopened),before);
 const r=compare(reopened,cancellation(queued.routineSchedule));assert.deepEqual(r.state,s);
});
test('detailed owners cross Monday with the same calendar, time, receipts and NPC facts as canonical',()=>{
 const l=createHybridPlayerTransactionLab(fixture(),options);
 compare(l,schedule(l.snapshot()));
 const before=checkpoint(l),command={type:'routine.advance',minutes:18};
 assert.throws(()=>l.execute(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(l),before);
 const r=compare(l,command);
 assert.equal(r.state.timeline.minute,monday+3);assert.equal(r.state.routineSchedule,undefined);
 assert.deepEqual(r.state.week,weekOf('water'));
 assert.equal(r.receipts.filter(x=>x.reason==='daily.housing').length,1);
 for(const report of Object.values(r.populationAdvance.reports))assert.equal(report.elapsed,18);
 const reopened=loadHybridPlayerTransactionLab(l.saveCanonical(),options);
 assert.deepEqual(reopened.snapshot(),r.state);
 compare(reopened,{type:'routine.advance',minutes:2});
});
test('paid work crossing Monday completes before applying; short automatic prefixes also settle',()=>{
 const l=createHybridPlayerTransactionLab(fixture({place:'work'}),options);
 compare(l,{type:'activity.start',id:'work',duration:20});
 compare(l,schedule(l.snapshot(),weekOf('rest')));
 const boundary=compare(l,{type:'advance',minutes:15});
 assert.equal(boundary.state.timeline.minute,monday);
 assert.equal(boundary.state.timeline.activity.id,'work');assert(boundary.state.routineSchedule);
 const reopened=loadHybridPlayerTransactionLab(l.saveCanonical(),options),before=checkpoint(reopened);
 const cmd={type:'routine.advance',minutes:8};
 assert.throws(()=>reopened.execute(cmd,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(reopened),before);
 const done=compare(reopened,cmd);
 assert.equal(done.elapsed,8);assert.equal(done.paid,5);
 assert.equal(done.state.routineSchedule,undefined);assert.equal(done.state.timeline.minute,monday+8);
 assert.deepEqual(done.state.week,weekOf('rest'));
 assert.equal(BigInt(done.state.moneyCents)-BigInt(boundary.state.moneyCents),75n);
});
test('a compact registry keeps ownership and exact player and NPC time/money across activation',()=>{
 const s=fixture(),l=createHybridPlayerTransactionLab(s,options);
 l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 const before=checkpoint(l),q=l.execute(schedule(before.state));assert(q.ok,q.code);
 assert.deepEqual(l.inspectRepresentations(),before.registry);
 const expected=run(q.state,{type:'routine.advance',minutes:18});
 const r=l.executeObserved({type:'routine.advance',minutes:18});assert(r.ok,r.code);
 assert.equal(r.elapsed,18);assert.deepEqual(r.receipts,expected.receipts);
 const actual=l.snapshot(),{population:ap,...player}=actual,{population:ep,...oracle}=expected.state;
 assert.deepEqual(player,oracle);
 for(const id of activePopulationIds(ap)){
  assert.equal(ap.actors[id].moneyCents,ep.actors[id].moneyCents);
  assert.equal(ap.actors[id].payrollRemainder,ep.actors[id].payrollRemainder);
 }
 assert.equal(actual.timeline.minute,monday+3);assert.equal(actual.routineSchedule,undefined);
 assert.deepEqual(loadMinuteGame(l.saveCanonical()),actual);
 assert(!Object.hasOwn(r,'state')&&!Object.hasOwn(r,'populationAdvance')&&!Object.hasOwn(r,'npcReports'));
});
test('pilot API persists a scheduled snapshot only through its isolated explicit checkpoint',()=>{
 const bytes=new Map([['routinebound-minute-lab-v2','ordinary-sentinel']]);
 const storage={getItem:k=>bytes.get(k)??null,setItem:(k,v)=>bytes.set(k,v)};
 const p=createHybridPilotSession({storage});p.start(4);
 const player=p.view().observation.player;
 const r=p.execute(schedule(player));assert(r.ok,r.code);
 assert.equal(r.elapsed,0);assert(r.observation.player.routineSchedule);
 assert.equal(bytes.has(hybridPilotSaveKey),false);
 assert(p.save().ok);
 const saved=loadMinuteGame(bytes.get(hybridPilotSaveKey));
 const reopened=createHybridPilotSession({storage});assert(reopened.view().ready);
 assert.deepEqual(reopened.view().observation.player.routineSchedule,saved.routineSchedule);
 const cancelled=reopened.execute(cancellation(saved.routineSchedule));assert(cancelled.ok,cancelled.code);
 assert.equal(cancelled.observation.player.routineSchedule,undefined);
 assert.deepEqual(loadMinuteGame(bytes.get(hybridPilotSaveKey)),saved);
 assert(reopened.save().ok);assert.equal(loadMinuteGame(bytes.get(hybridPilotSaveKey)).routineSchedule,undefined);
 assert.equal(bytes.get('routinebound-minute-lab-v2'),'ordinary-sentinel');
});

test('real walking travel crossing Monday preserves route, exact distance and arrival before activation',()=>{
 const l=createHybridPlayerTransactionLab(fixture(),options);
 compare(l,{type:'routine.advance',minutes:10});
 compare(l,{type:'activity.cancel'});
 const started=compare(l,{type:'activity.start',id:'travel',destination:'work'}).state;
 const arrival=started.timeline.activity.end;
 assert.equal(started.timeline.minute,monday-5);assert(arrival>monday);
 const originalRoute=structuredClone(started.timeline.activity.route);
 compare(l,schedule(l.snapshot(),weekOf('work')));
 const boundary=compare(l,{type:'advance',minutes:5});
 assert.equal(boundary.state.timeline.minute,monday);
 assert.equal(boundary.state.place,null);assert(boundary.state.routineSchedule);
 assert.deepEqual(boundary.state.timeline.activity.route,originalRoute);
 assert.deepEqual(boundary.state.week,started.week);
 const reloaded=loadHybridPlayerTransactionLab(l.saveCanonical(),options);
 const before=checkpoint(reloaded),command={type:'advance',minutes:arrival-monday+10};
 assert.throws(()=>reloaded.execute(command,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});
 assert.deepEqual(checkpoint(reloaded),before);
 const done=compare(reloaded,command);
 assert.equal(done.elapsed,arrival-monday);assert.equal(done.state.timeline.minute,arrival);
 assert.equal(done.state.place,'work');assert.equal(done.state.timeline.activity,null);
 assert.equal(done.state.routineSchedule,undefined);assert.deepEqual(done.state.week,weekOf('work'));
 assert.equal(boundary.travelMeters.walk+done.travelMeters.walk,960);
 assert.deepEqual(loadMinuteGame(reloaded.saveCanonical()),done.state);
});
test('confirmed exclusive conversation ending exactly on Monday settles once before switching calendars',()=>{
 const l=createHybridPlayerTransactionLab(fixture(),options);
 const started=compare(l,{type:'encounter.start',npcId:'m',duration:15}).state;
 assert.equal(started.encounters.active.end,monday);
 const beforeSchedule=started.encounters.active;
 const queued=compare(l,schedule(started,weekOf('sleep'))).state;
 assert.deepEqual(queued.encounters.active,beforeSchedule);
 assert.equal(queued.encounters.history.m,undefined);
 const partial=compare(l,{type:'advance',minutes:7});
 assert(partial.state.routineSchedule);assert.equal(partial.state.encounters.history.m,undefined);
 assert.equal(partial.state.encounters.active.end,monday);
 const reopened=loadHybridPlayerTransactionLab(l.saveCanonical(),options);
 assert(reopened.view('m').pinned);
 const finished=compare(reopened,{type:'advance',minutes:8});
 assert.equal(finished.state.timeline.minute,monday);
 assert.equal(finished.state.encounters.active,null);
 assert.deepEqual(finished.state.encounters.history.m,{sessions:1,minutes:15,lastMinute:monday});
 assert.equal(finished.state.routineSchedule,undefined);assert.deepEqual(finished.state.week,weekOf('sleep'));
 assert.equal(partial.activityMinutes.conversation+finished.activityMinutes.conversation,15);
 const next=compare(reopened,{type:'routine.advance',minutes:3});
 assert.deepEqual(next.state.encounters.history.m,finished.state.encounters.history.m);
});
test('an invitation at the Monday boundary pauses the old week; accepting, declining and cancelling remain distinct',()=>{
 const l=createHybridPlayerTransactionLab(fixture(),options);
 compare(l,{type:'initiative.configure',enabled:true});
 compare(l,schedule(l.snapshot(),weekOf('sleep')));
 const r=compare(l,{type:'routine.advance',minutes:30});
 assert.equal(r.code,'INVITATION_PENDING');assert.equal(r.elapsed,15);
 assert.equal(r.state.timeline.minute,monday);assert(r.state.initiative.pending);assert(r.state.routineSchedule);
 assert.deepEqual(r.state.week,weekOf('rest'));
 const offer=r.state.initiative.pending;
 const bytes=l.saveCanonical(),accept=loadHybridPlayerTransactionLab(bytes,options),
  decline=loadHybridPlayerTransactionLab(bytes,options),cancel=loadHybridPlayerTransactionLab(bytes,options);
 for(const owner of [accept,decline,cancel]){
  const frozen=checkpoint(owner),pause=compare(owner,{type:'routine.advance',minutes:15});
  assert.equal(pause.code,'INVITATION_PENDING');assert.equal(pause.elapsed,0);
  assert.deepEqual(checkpoint(owner),frozen);
 }
 const rejected=compare(decline,{type:'initiative.respond',accept:false});
 assert.equal(rejected.elapsed,0);assert.equal(rejected.state.initiative.pending,null);
 assert.equal(rejected.state.routineSchedule,undefined);assert.deepEqual(rejected.state.week,weekOf('sleep'));
 const cancelled=compare(cancel,cancellation(r.state.routineSchedule));
 assert.deepEqual(cancelled.state.initiative.pending,offer);
 assert.deepEqual(cancelled.state.week,weekOf('rest'));assert.equal(cancelled.state.routineSchedule,undefined);
 const accepted=compare(accept,{type:'initiative.respond',accept:true});
 assert.equal(accepted.elapsed,0);assert(accepted.state.routineSchedule);assert(accepted.state.encounters.active);
 assert.equal(accepted.state.encounters.history[offer.npcId],undefined);
 const end=compare(accept,{type:'advance',minutes:offer.duration});
 assert.equal(end.state.timeline.minute,monday+offer.duration);
 assert.deepEqual(end.state.encounters.history[offer.npcId],{sessions:1,minutes:offer.duration,lastMinute:monday+offer.duration});
 assert.equal(end.state.routineSchedule,undefined);assert.deepEqual(end.state.week,weekOf('sleep'));
 assert.deepEqual(l.snapshot(),r.state);
});
test('a valid overdue checkpoint with an already served meal waits for the next hour without replaying it',()=>{
 // Exercise a defensive load case: a pending snapshot from Sunday is
 // paired with an otherwise valid Monday checkpoint generated using the old week.
 // This is a deliberately constructed checkpoint, not a normal gameplay path.
 const start=fixture({week:weekOf('eat')});
 const queued=run(start,schedule(start,weekOf('sleep'))).state;
 const old=run(start,{type:'routine.advance',minutes:40}).state;
 assert.equal(old.timeline.minute,monday+25);
 assert.equal(old.timeline.activity,null);assert.equal(old.servedSlot,monday/60);
 const pending=loadMinuteGame(JSON.stringify({...old,routineSchedule:queued.routineSchedule}));
 const l=loadHybridPlayerTransactionLab(JSON.stringify(pending),options);
 const before=checkpoint(l),command={type:'routine.advance',minutes:35};
 const r=compare(l,command);
 assert.equal(r.elapsed,35);assert.equal(r.state.timeline.minute,monday+60);
 assert.equal(r.activityMinutes.eat,undefined);
 assert.equal(r.receipts.filter(x=>x.reason==='activity.eat').length,0);
 assert.equal(r.state.moneyCents,old.moneyCents);
 assert.equal(r.state.routineSchedule,undefined);assert.deepEqual(r.state.week,weekOf('sleep'));
 assert.deepEqual(before.state,pending);
 assert.deepEqual(loadMinuteGame(l.saveCanonical()),r.state);
});

test('automatic protected completion reports OK independent of internal manual prefixes; manual completion remains explicit',()=>{
 const l=createHybridPlayerTransactionLab(fixture({place:'work'}),options);
 compare(l,{type:'activity.start',id:'work',duration:20});
 compare(l,schedule(l.snapshot(),weekOf('rest')));
 compare(l,{type:'advance',minutes:15});
 const bytes=l.saveCanonical(),manual=loadHybridPlayerTransactionLab(bytes,options);
 const automatic=loadHybridPlayerTransactionLab(bytes,options),observed=loadHybridPlayerTransactionLab(bytes,options);
 const a=compare(automatic,{type:'routine.advance',minutes:5});
 const b=compare(manual,{type:'advance',minutes:5});
 const c=observed.executeObserved({type:'routine.advance',minutes:5});
 assert.equal(a.code,'OK');assert.equal(b.code,'ACTIVITY_COMPLETE');assert.equal(c.code,'OK');
 assert.deepEqual(a.state,b.state);assert.deepEqual(observed.snapshot(),a.state);
 assert.equal(a.elapsed,5);assert.equal(a.paid,5);assert.equal(a.completed,true);
 assert.equal(a.state.routineSchedule,undefined);assert.deepEqual(a.state.week,weekOf('rest'));
 assert.deepEqual(a.receipts,b.receipts);assert.deepEqual(c.receipts,a.receipts);
});

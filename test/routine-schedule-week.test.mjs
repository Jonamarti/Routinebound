import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {nextRoutineMonday,MAX_MINUTE} from '../web/domain/clock.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
const monday=8640,weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const game=(opts={})=>createMinuteGame({profile:'basic',week:weekOf('rest'),minute:monday-5,...opts});
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const before=structuredClone(s),r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);assert.deepEqual(s,before);};
const command=(s,week=weekOf('water'))=>({type:'routine.scheduleWeek',name:'Nueva semana',week,expectedMinute:s.timeline.minute,expectedServedSlot:s.servedSlot,expectedWeek:structuredClone(s.week)});
const schedule=(s,week)=>run(s,command(s,week)).state;
const cancel=q=>({type:'routine.cancelScheduledWeek',expectedAt:q.at,expectedCreatedAt:q.createdAt,expectedName:q.name,expectedWeek:structuredClone(q.week)});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
function oracleApply(s,week){
 return run(s,{type:'routine.applyWeek',week,expectedMinute:s.timeline.minute,expectedServedSlot:s.servedSlot,expectedWeek:structuredClone(s.week)}).state;
}
test('strict Monday uses Tuesday epoch and respects clock horizon',()=>{
 assert.equal(nextRoutineMonday(0),monday);
 assert.equal(nextRoutineMonday(monday-1),monday);
 assert.equal(nextRoutineMonday(monday),monday+10080);
 assert.equal(nextRoutineMonday(MAX_MINUTE),null);
 assert.throws(()=>nextRoutineMonday(-1));
 const s=game({minute:MAX_MINUTE});reject(s,command(s),'CLOCK_HORIZON');
});
test('schedule is a detached persistent snapshot and cancel is exact and zero-time',()=>{
 const s=game(),week=weekOf('water'),q=schedule(s,week);
 assert.deepEqual(q,{...s,routineSchedule:{version:1,createdAt:monday-5,at:monday,name:'Nueva semana',week:weekOf('water')}});
 week[0][0]='work';assert.equal(q.routineSchedule.week[0][0],'water');assert.deepEqual(reload(q),q);
 const prefix=auto(q,1).state;prefix.routineSchedule.week[0][0]='study';assert.equal(q.routineSchedule.week[0][0],'water');
 reject(q,command(q),'ROUTINE_SCHEDULE_EXISTS');
 reject(q,{type:'routine.set',day:1,hour:3,id:'water'},'ROUTINE_SCHEDULE_EXISTS');
 reject(q,{...command(q),type:'routine.applyWeek'},'ROUTINE_SCHEDULE_EXISTS');
 reject(q,{...cancel(q.routineSchedule),expectedName:'Otro'},'ROUTINE_PREVIEW_STALE');
 const removed=run(reload(q),cancel(q.routineSchedule));assert.equal(removed.elapsed,0);assert.deepEqual(removed.state,s);
 reject(s,cancel(q.routineSchedule),'NO_ROUTINE_SCHEDULE');
 reject(s,{...command(s),expectedMinute:s.timeline.minute+1},'ROUTINE_PREVIEW_STALE');
});
test('malformed scheduled saves and unsupported NPC schedules cannot be loaded',()=>{
 const q=schedule(game());
 for(const mutate of [s=>s.routineSchedule.at++,s=>s.routineSchedule.createdAt++,s=>s.routineSchedule.version=99,
  s=>s.routineSchedule.week[0].pop(),s=>s.routineSchedule.name=' ',s=>s.routineSchedule.extra=true]){
  const broken=structuredClone(q);mutate(broken);assert.throws(()=>reload(broken),{code:'INVALID_ROUTINE_SCHEDULE'});
 }
 const world=game({walking:true,population:true});
 world.population.actors.m.routineSchedule=q.routineSchedule;
 assert.throws(()=>reload(world),{code:'INVALID_NPC_ROUTINE_SCHEDULE'});
});
test('crossing Monday matches two ordinary world prefixes with the replacement between them',()=>{
 let s=game({walking:true,population:true});s=run(s,{type:'payroll.monthly.enable'}).state;
 const week=weekOf('water'),queued=schedule(s,week);
 const before=structuredClone(queued),old=auto(s,5);
 assert.equal(old.state.timeline.activity,null);
 const changed=oracleApply(old.state,week),after=auto(changed,3);
 const full=auto(reload(queued),8);
 assert.deepEqual(full.state,after.state);assert.equal(full.elapsed,8);
 assert.deepEqual(full.receipts,[...old.receipts,...after.receipts]);
 assert.equal(full.receipts.filter(r=>r.reason==='daily.housing').length,1);
 for(const report of Object.values(full.npcReports))assert.equal(report.elapsed,8);
 assert.deepEqual(queued,before);
 const atBoundary=auto(queued,5);assert.deepEqual(atBoundary.state,changed);
 assert.deepEqual(auto(reload(atBoundary.state),3).state,full.state);
});
test('paid work spanning Monday finishes once before applying the new calendar',()=>{
 let s=game({place:'work'});s=run(s,{type:'activity.start',id:'work',duration:10}).state;
 const week=weekOf('rest'),queued=schedule(s,week),boundary=advance(queued,5);
 assert.equal(boundary.state.timeline.minute,monday);
 assert.equal(boundary.state.timeline.activity.id,'work');assert(boundary.state.routineSchedule);
 const done=advance(reload(boundary.state),20);
 const old=advance(s,10),expected=oracleApply(old.state,week);
 assert.equal(done.elapsed,5);assert.equal(done.paid,5);assert.deepEqual(done.state,expected);
 assert.equal(BigInt(done.state.moneyCents)-BigInt(s.moneyCents),150n-1200n);
 const full=auto(queued,13),tail=auto(expected,3);
 assert.deepEqual(full.state,tail.state);assert.equal(full.paid,10);
});
test('real walking travel remains on its route through Monday and finishes before applying',()=>{
 const s=run(game({walking:true}),{type:'activity.start',id:'travel',destination:'work'}).state;
 const week=weekOf('sleep'),queued=schedule(s,week);
 const boundary=advance(queued,5);assert(boundary.state.routineSchedule);assert.equal(boundary.state.timeline.activity.id,'travel');
 const remaining=s.timeline.activity.end-monday;
 assert(remaining>0);
 const done=advance(reload(boundary.state),remaining);
 const expected=oracleApply(advance(s,s.timeline.activity.end-s.timeline.minute).state,week);
 assert.deepEqual(done.state,expected);assert.equal(done.state.place,'work');
 assert.equal(done.state.routineSchedule,undefined);
});
test('decision pause before the boundary retains the scheduled snapshot after reload',()=>{
 const s=game({profile:'full',minute:monday-60,place:'school',week:weekOf('study')});
 s.skills.coding=4.99;s.memory.coding=4.99;
 const queued=schedule(s,weekOf('rest')),stopped=auto(queued,120);
 assert.equal(stopped.code,'EVENT_PENDING');assert(stopped.state.timeline.minute<monday);
 assert.deepEqual(stopped.state.routineSchedule,queued.routineSchedule);
 const blocked=auto(reload(stopped.state),120);assert.equal(blocked.elapsed,0);assert.deepEqual(blocked.state,stopped.state);
 const cancelled=run(blocked.state,cancel(queued.routineSchedule));assert.equal(cancelled.state.event,stopped.state.event);
 assert.equal(cancelled.state.routineSchedule,undefined);
});
test('indexed hybrid explicitly rejects pending schedule rather than silently ignoring it',()=>{
 let s=game({minute:monday-15,walking:true,population:true});
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 const q=schedule(s);assert.throws(()=>createHybridPlayerTransactionLab(q),{code:'HYBRID_ROUTINE_SCHEDULE_UNSUPPORTED'});
 assert.throws(()=>loadHybridPlayerTransactionLab(JSON.stringify(q)),{code:'HYBRID_ROUTINE_SCHEDULE_UNSUPPORTED'});
});

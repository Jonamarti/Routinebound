import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,step,advance,move,decide,load} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {createDebug} from '../web/debug/core.mjs';
import {initializeDomestic} from '../web/domain/domestic.mjs';

const monday=144,weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const game=(opts={})=>({...initial('basic'),hour:monday-1,week:weekOf('rest'),...opts});
const run=(s,c)=>{const r=executeCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const reject=(s,c,code)=>{const before=structuredClone(s),r=executeCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);assert.deepEqual(s,before);assert.deepEqual(r.trace,[]);};
const command=(s,week=weekOf('water'))=>({type:'routine.scheduleWeek',name:'Nueva semana',week,expectedHour:s.hour,expectedWeek:structuredClone(s.week)});
const schedule=(s,week)=>run(s,command(s,week)).state;
const cancel=q=>({type:'routine.cancelScheduledWeek',expectedAt:q.at,expectedCreatedAt:q.createdAt,expectedName:q.name,expectedWeek:structuredClone(q.week)});
const reload=s=>load(JSON.stringify(s));
const activation={name:'Nueva semana',at:8640,appliedAt:8640};
test('schedule is detached, zero-time, persistent and cancellable with exact identity',()=>{
 const s=game(),week=weekOf('water'),before=structuredClone(s),r=run(s,command(s,week)),q=r.state;
 assert.deepEqual(q,{...s,routineSchedule:{version:1,createdAt:8580,at:8640,name:'Nueva semana',week}});
 assert.deepEqual(s,before);assert.equal(r.traceCount,1);
 assert.equal(r.trace[0].hourBefore,143);assert.equal(r.trace[0].hourAfter,143);assert.equal(r.trace[0].delta.moneyCents,'0');
 assert.deepEqual(r.trace[0].moneyLedger,[]);assert.deepEqual(r.trace[0].inventoryLedger,[]);
 week[0][0]='work';assert.equal(q.routineSchedule.week[0][0],'water');assert.deepEqual(reload(q),q);
 reject(q,command(q),'ROUTINE_SCHEDULE_EXISTS');
 for(const c of [{type:'routine.set',day:0,hour:0,id:'water'},{type:'routine.copyWorkdays',day:0},{type:'routine.restore'},{...command(q),type:'routine.applyWeek'}])
  reject(q,c,'ROUTINE_SCHEDULE_EXISTS');
 reject(q,{...cancel(q.routineSchedule),expectedName:'Otro'},'ROUTINE_PREVIEW_STALE');
 reject(q,{...cancel(q.routineSchedule),expectedWeek:weekOf('work')},'ROUTINE_PREVIEW_STALE');
 const removed=run(reload(q),cancel(q.routineSchedule));assert.deepEqual(removed.state,s);
 assert.equal(removed.trace[0].routineActivation,undefined);assert.equal(removed.trace[0].delta.moneyCents,'0');
 reject(s,cancel(q.routineSchedule),'NO_ROUTINE_SCHEDULE');
});
test('strict Monday, horizon and invalid previews or schedules reject without mutation',()=>{
 const s=game(),cmd=command(s),sparse=weekOf('rest');delete sparse[0][0];
 assert.equal(schedule(game({hour:0})).routineSchedule.at,8640);
 assert.equal(schedule(game({hour:144})).routineSchedule.at,18720);
 const horizon=game({hour:100_000_000});reject(horizon,command(horizon),'CLOCK_HORIZON');
 reject(s,{...cmd,expectedHour:s.hour-1},'ROUTINE_PREVIEW_STALE');
 reject(s,{...cmd,week:sparse},'INVALID_WEEK');
 for(const name of ['', ' ', ' x', 'x'.repeat(81),null])reject(s,{...cmd,name},'INVALID_ROUTINE_SCHEDULE');
});
test('hourly reload rejects malformed, non-aligned and impossible overdue snapshots',()=>{
 const q=schedule(game());
 for(const mutate of [s=>s.routineSchedule.at++,s=>s.routineSchedule.createdAt--,s=>s.routineSchedule.createdAt+=60,
  s=>s.routineSchedule.version=99,s=>s.routineSchedule.week[0].pop(),s=>s.routineSchedule.name=' ',s=>s.routineSchedule.extra=true,
  s=>s.routineSchedule=null]){
  const broken=structuredClone(q);mutate(broken);assert.throws(()=>reload(broken),/INVALID_ROUTINE_SCHEDULE/);
 }
 const overdue={...step(game()),routineSchedule:q.routineSchedule};
 assert.throws(()=>reload(overdue),/INVALID_ROUTINE_SCHEDULE/);
});
test('automatic multi-hour advance crosses Monday once and matches independent old and new week execution',()=>{
 const s=game(),week=weekOf('water'),q=schedule(s,week),before=structuredClone(q);
 const old=run(s,{type:'advance',hours:1}),changed={...old.state,week},tail=run(changed,{type:'advance',hours:2});
 const full=run(reload(q),{type:'advance',hours:3});
 assert.deepEqual(full.state,tail.state);assert.equal(full.state.hour,146);assert.deepEqual(q,before);
 assert.deepEqual(advance(q,3),full.state);
 assert.equal(full.traceCount,3);assert.deepEqual(full.trace[0].routineActivation,activation);
 const {routineActivation,...ordinary}=full.trace[0];assert.deepEqual(ordinary,old.trace[0]);
 assert.deepEqual(full.trace.slice(1),tail.trace);
 assert.equal(full.trace.flatMap(t=>t.moneyLedger).filter(x=>x.reason==='daily.housing').length,1);
 const atBoundary=run(q,{type:'advance',hours:1});assert.deepEqual(atBoundary.state,changed);
 assert.deepEqual(run(reload(atBoundary.state),{type:'advance',hours:2}).state,full.state);
});
test('manual travel, activity and domestic purchase settle their exact effects before changing week',()=>{
 const week=weekOf('water');
 const cases=[
  [game(),{type:'move',id:'gym'}],
  [game(),{type:'activity',id:'eat'}],
  [game({place:'work',domestic:initializeDomestic(143)}),{type:'domestic.buy',product:'rice',quantity:1}]
 ];
 for(const [s,cmd] of cases){
  const old=run(s,cmd),queued=schedule(s,week),r=run(queued,cmd);
  assert.deepEqual(r.state,{...old.state,week});assert.equal(r.state.hour,144);
  const {routineActivation,...ordinary}=r.trace[0];assert.deepEqual(routineActivation,activation);
  assert.deepEqual(ordinary,old.trace[0]);
  assert.deepEqual(reload(r.state),r.state);
 }
 const s=game();assert.deepEqual(move(schedule(s,week),'gym'),{...move(s,'gym'),week});
});
test('decision at Monday freezes the old week; resolve or cancel independently without advancing time',()=>{
 const s={...initial(),hour:143,place:'school',week:weekOf('study')};
 s.skills.coding=4.9;s.memory.coding=4.9;
 const week=weekOf('water'),q=schedule(s,week),ordinary=run(s,{type:'advance',hours:4});
 assert.equal(ordinary.state.event,'project');assert.equal(ordinary.state.hour,144);
 const boundary=run(q,{type:'advance',hours:4});
 assert.equal(boundary.code,'EVENT_PENDING');assert.deepEqual(boundary.state,{...ordinary.state,routineSchedule:q.routineSchedule});
 assert.equal(boundary.trace[0].routineActivation,undefined);
 const pending=reload(boundary.state);assert.deepEqual(run(pending,{type:'advance',hours:4}).state,pending);
 const cancelled=run(pending,cancel(q.routineSchedule));assert.deepEqual(cancelled.state,ordinary.state);
 reject(ordinary.state,command(ordinary.state),'EVENT_PENDING');
 for(const accept of [true,false]){
  const expected=run(ordinary.state,{type:'event.resolve',accept});
  const result=run(pending,{type:'event.resolve',accept});
  assert.deepEqual(result.state,{...expected.state,week});assert.equal(result.state.hour,144);
  const {routineActivation,...record}=result.trace[0];assert.deepEqual(routineActivation,activation);assert.deepEqual(record,expected.trace[0]);
  assert.deepEqual(decide(pending,accept),result.state);assert.deepEqual(reload(result.state),result.state);
 }
});
test('debug schedules and cancels through the normal durable commit hook, with trace and undo',()=>{
 let state=game(),fail=true,commits=0,traces=[];
 const before=structuredClone(state),week=weekOf('water');
 const api=createDebug({getState:()=>state,commit:next=>{state=next},commitRoutine:next=>{if(fail)throw Error('quota');commits++;state=next},
  appendTrace:records=>traces.push(...records),listRoutines:()=>[{id:'a',name:'Nueva semana'}],getRoutineWeek:()=>week});
 assert.equal(api.execute('routine.inspectSchedule').result,null);
 assert(!api.execute('routine.scheduleWeek missing').ok);assert(!api.execute('routine.scheduleWeek a').ok);
 assert.deepEqual(state,before);assert.equal(commits,0);assert.equal(traces.length,0);assert(!api.execute('debug.undo').ok);
 fail=false;assert(api.execute('routine.scheduleWeek a').ok);const q=structuredClone(state);
 assert.deepEqual(q,schedule(before,week));assert.deepEqual(api.execute('routine.inspectSchedule').result,q.routineSchedule);
 fail=true;assert(!api.execute('routine.cancelScheduledWeek').ok);assert.deepEqual(state,q);
 fail=false;assert(api.execute('routine.cancelScheduledWeek').ok);assert.deepEqual(state,before);assert.equal(commits,2);
 assert(api.execute('debug.undo').ok);assert.deepEqual(state,q);
 assert(api.execute('time.advance 1h').ok);assert.deepEqual(state,{...step(before),week});
 assert.deepEqual(traces.at(-1).routineActivation,activation);
});

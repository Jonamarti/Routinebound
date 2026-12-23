import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,activities,step,load} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {createMinuteGame,executeMinuteCommand,minuteDurations} from '../web/application/minute-engine.mjs';
import {createDebug} from '../web/debug/core.mjs';
import {initializeDomestic} from '../web/domain/domestic.mjs';
import {confirmedRoutineWeek} from '../web/domain/routines.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const command=(state,week)=>({type:'routine.applyWeek',week,expectedWeek:structuredClone(state.week),expectedHour:state.hour});
test('hourly application preserves all non-calendar facts, returns a detached week and emits a zero-time trace',()=>{
 const state={...initial('basic'),hour:83,domestic:initializeDomestic(83)},week=weekOf('rest'),before=structuredClone(state);
 const r=executeCommand(state,command(state,week));assert(r.ok,r.error);
 assert.deepEqual(state,before);assert.deepEqual(r.state,{...before,week});
 assert.equal(r.traceCount,1);const record=r.trace[0];assert.equal(record.command,'routine.applyWeek');
 assert.equal(record.hourBefore,83);assert.equal(record.hourAfter,83);assert.equal(record.delta.moneyCents,'0');
 assert(Object.values(record.delta.needs).every(n=>n===0));assert(Object.values(record.delta.skills).every(n=>n===0));
 assert.deepEqual(record.moneyLedger,[]);assert.deepEqual(record.inventoryLedger,[]);
 week[0][0]='work';assert.equal(r.state.week[0][0],'rest');assert.notEqual(r.state.week[0],r.state.week[1]);
 assert.deepEqual(load(JSON.stringify(r.state)),r.state);
 const next=executeCommand(r.state,{type:'advance',hours:1});assert(next.ok);assert.deepEqual(next.state,step(r.state));
});
test('hourly dense validation, event protection and stale preview are atomic',()=>{
 const s={...initial('basic'),hour:83},w=weekOf('rest'),cmd=command(s,w),sparse=weekOf('rest');delete sparse[0][0];
 for(const [state,c,code] of [[s,{...cmd,week:sparse},'INVALID_WEEK'],[s,{...cmd,expectedWeek:[]},'INVALID_WEEK'],
  [s,{...cmd,week:weekOf('domestic.buy')},'INVALID_WEEK'],[s,{...cmd,expectedHour:82},'ROUTINE_PREVIEW_STALE'],
  [s,{...cmd,expectedWeek:weekOf('water')},'ROUTINE_PREVIEW_STALE']]){
  const before=structuredClone(state),r=executeCommand(state,c);assert.equal(r.code,code);assert(!r.ok);assert.equal(r.state,state);assert.deepEqual(state,before);assert.deepEqual(r.trace,[]);
 }
 let pending=initial();pending.place='school';pending.skills.coding=4.9;pending.memory.coding=4.9;pending=step(pending,'study');assert(pending.event);
 const rejected=executeCommand(pending,command(pending,w));assert.equal(rejected.code,'EVENT_PENDING');assert.equal(rejected.state,pending);
});
test('shared replacement copies the same valid calendar for hourly and minute clock owners',()=>{
 const week=weekOf('rest'),h=initial('basic'),m=createMinuteGame({profile:'basic'});
 const a=executeCommand(h,command(h,week)),b=executeMinuteCommand(m,{type:'routine.applyWeek',week,
  expectedWeek:m.week,expectedMinute:m.timeline.minute,expectedServedSlot:m.servedSlot});
 assert(a.ok,a.code);assert(b.ok,b.code);assert.deepEqual(a.state.week,b.state.week);assert.equal(b.elapsed,0);
 assert.deepEqual(confirmedRoutineWeek(h.week,week,h.week,activities,true),week);
 assert.deepEqual(confirmedRoutineWeek(m.week,week,m.week,minuteDurations,true),week);
 for(const catalog of [activities,minuteDurations])assert.throws(()=>confirmedRoutineWeek(week,week,week,catalog,false),{code:'ROUTINE_PREVIEW_STALE'});
});
test('developer command uses normal authorization, durable commit hook, trace and undo',()=>{
 let state={...initial('basic'),hour:83},fail=true,commits=0,traces=[];
 const before=structuredClone(state),week=weekOf('rest');
 const api=createDebug({getState:()=>state,commit:next=>{state=next;},commitRoutine:next=>{if(fail)throw Error('quota');commits++;state=next;},
  appendTrace:records=>traces.push(...records),listRoutines:()=>[{id:'rest',name:'Descanso'}],
  getRoutineWeek:id=>{if(id!=='rest')throw Error('missing');return week;}});
 assert.deepEqual(api.execute('routine.list').result,[{id:'rest',name:'Descanso'}]);
 assert(!api.execute('routine.applyWeek missing').ok);assert(!api.execute('routine.applyWeek rest').ok);assert.deepEqual(state,before);
 assert.equal(commits,0);assert.equal(traces.length,0);assert(!api.execute('debug.undo').ok);
 fail=false;assert(api.execute('routine.applyWeek rest').ok);assert.equal(commits,1);
 assert.deepEqual(state,{...before,week});assert.equal(traces[0].command,'routine.applyWeek');
 assert(api.execute('debug.undo').ok);assert.deepEqual(state,before);
});

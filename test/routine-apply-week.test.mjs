import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const command=(state,week)=>({type:'routine.applyWeek',week,expectedMinute:state.timeline.minute,expectedServedSlot:state.servedSlot,expectedWeek:structuredClone(state.week)});
const run=(state,cmd)=>{const r=executeMinuteCommand(state,cmd);assert(r.ok,r.code);return r;};
const reject=(state,cmd,code)=>{const before=structuredClone(state),r=executeMinuteCommand(state,cmd);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);assert.deepEqual(state,before);};
test('midweek whole-calendar replacement preserves every non-week fact in a populated world',()=>{
 let s=createMinuteGame({profile:'basic',walking:true,food:true,population:true,minute:2950});
 s=run(s,{type:'payroll.monthly.enable'}).state;
 const before=structuredClone(s),week=weekOf('rest');week[3][2]='study';
 const r=run(s,command(s,week)),expected=structuredClone(week);
 assert.equal(r.elapsed,0);assert.equal(r.paid,0);assert.deepEqual(r.receipts,[]);assert.deepEqual(r.npcReports,{});
 assert.deepEqual(s,before);assert.deepEqual(r.state,{...before,week:expected});
 week[0][0]='work';assert.deepEqual(r.state.week,expected);assert.notEqual(r.state.week[0],r.state.week[1]);
 assert.deepEqual(loadMinuteGame(JSON.stringify(r.state)),r.state);
 const continued=run(r.state,{type:'routine.advance',minutes:1});
 assert.equal(continued.state.timeline.minute,2951);
});
test('whole-calendar application validates both weeks and stale preview without partial edits',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('rest')});
 const proposed=weekOf('study'),cmd=command(s,proposed);
 const sparse=weekOf('rest');delete sparse[0][3];
 for(const invalid of [null,[],sparse,weekOf('domestic.buy')])reject(s,{...cmd,week:invalid},'INVALID_WEEK');
 reject(s,{...cmd,expectedWeek:[]},'INVALID_WEEK');
 reject(s,{...cmd,expectedMinute:1},'ROUTINE_PREVIEW_STALE');
 reject(s,{...cmd,expectedServedSlot:0},'ROUTINE_PREVIEW_STALE');
 const edited=run(s,{type:'routine.set',day:2,hour:3,id:'water'}).state;
 reject(edited,cmd,'ROUTINE_PREVIEW_STALE');
});
test('current served slot cannot change; same slot can coexist with future edits and is not replayed',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('eat')});
 const served=run(s,{type:'routine.advance',minutes:25}).state;
 assert.equal(served.servedSlot,0);
 reject(served,command(served,weekOf('rest')),'SLOT_ALREADY_SERVED');
 const next=weekOf('rest');next[1][0]='eat';
 const applied=run(served,command(served,next));
 assert.equal(applied.state.servedSlot,0);assert.equal(applied.state.moneyCents,served.moneyCents);
 const remaining=run(loadMinuteGame(JSON.stringify(applied.state)),{type:'routine.advance',minutes:35});
 assert.equal(remaining.activityMinutes.eat,undefined);
 assert.equal(remaining.state.moneyCents,served.moneyCents);
});
test('activity, travel and event decisions block application without altering their progress',()=>{
 const s=createMinuteGame({profile:'basic',walking:true});
 for(const cmd of [{type:'activity.start',id:'rest',duration:20},{type:'activity.start',id:'travel',destination:'work'}]){
  const busy=run(s,cmd).state;reject(busy,command(busy,weekOf('rest')),'ACTIVITY_BUSY');
 }
 const studying=createMinuteGame({place:'school',week:weekOf('study')});
 studying.skills.coding=4.99;studying.memory.coding=4.99;
 const event=run(studying,{type:'routine.advance',minutes:60}).state;assert.equal(event.event,'project');
 reject(event,command(event,weekOf('rest')),'EVENT_PENDING');
});

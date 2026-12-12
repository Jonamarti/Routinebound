import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities} from '../web/application/minute-engine.mjs';
import {npcActor,replaceNpcActor} from '../web/application/minute-population.mjs';
import {npcDetailPlan} from '../web/application/npc-detail.mjs';
import {createNpcFrontierIndex,projectNpcFrontier} from '../web/application/actor-frontier-index.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
import {MAX_MINUTE} from '../web/domain/clock.mjs';
import {NEED_SCALE} from '../web/domain/minute-needs.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const project=(s,until,opts={remote:true})=>projectNpcFrontier(s,until,minuteActivities,opts);
const index=()=>createNpcFrontierIndex(minuteActivities);
const reload=s=>loadMinuteGame(JSON.stringify(s));
const compare=(a,b)=>a.minute-b.minute||(a.id<b.id?-1:a.id>b.id?1:0);
test('shadow work frontier predicts hydration before midnight, preserving the strict minute threshold',()=>{
 let s=createMinuteGame({profile:'basic',walking:true,minute:1430,place:'work'});
 s.needs.hydration=30*NEED_SCALE+250;
 s=run(s,{type:'hydration.configure',enabled:true}).state;
 s=run(s,{type:'activity.start',id:'work',duration:60,practicePercent:37}).state;
 const opts={remote:true,automaticHydration:true},original=structuredClone(s);
 assert.deepEqual(project(s,1490,opts),{minute:1432,mode:'exact',kind:'paid',activityId:'work',reasons:['hydration.recheck']});
 assert.deepEqual(s,original);
 for(let i=0;i<2;i++){
  const r=run(s,{type:'advance',minutes:1});s=r.state;
  assert.equal(r.paid,1);assert.equal(r.automaticWaterMinutes??0,0);
 }
 assert.equal(project(s,1490,opts).mode,'minute');
 const drink=run(reload(s),{type:'advance',minutes:1});
 assert.equal(drink.automaticWaterMinutes,1);assert.equal(drink.paid,1);
});
test('shadow walking deadline follows midnight and physical arrival, not a projected teleport',()=>{
 let s=createMinuteGame({profile:'basic',walking:true,minute:1435,place:'home'});
 s=run(s,{type:'activity.start',id:'travel',destination:'work'}).state;
 const arrival=s.timeline.activity.end;
 assert.equal(arrival,1447);
 assert.deepEqual(project(s,arrival).reasons,['day']);
 assert.equal(project(s,arrival).minute,1440);
 while(s.timeline.minute<1440)s=run(s,{type:'advance',minutes:1}).state;
 assert.equal(s.place,null);
 assert.deepEqual(project(reload(s),arrival),{minute:arrival,mode:'exact',kind:'walk',activityId:'travel',reasons:['arrival','window']});
 while(s.timeline.minute<arrival-1){
  s=run(s,{type:'advance',minutes:1}).state;assert.equal(s.place,null);
 }
 s=run(s,{type:'advance',minutes:1}).state;
 assert.equal(s.place,'work');assert.equal(s.timeline.activity,null);
});
test('idle, local detailed work and secondary actions are never mistaken for a safe remote span',()=>{
 let s=createMinuteGame({profile:'basic',walking:true,minute:540,place:'work'});
 assert.deepEqual(project(s,600),{minute:540,mode:'replan',kind:null,activityId:null,reasons:['agenda']});
 s=run(s,{type:'activity.start',id:'work',duration:60}).state;
 assert.equal(project(s,600,{remote:false}).mode,'minute');
 assert.equal(project(s,600).mode,'exact');
 s=run(s,{type:'secondary.start',id:'water'}).state;
 assert.deepEqual(project(s,600),{minute:541,mode:'minute',kind:null,activityId:'work',reasons:['detailed']});
});
test('index replaces same-minute replans, rebuilds after reload and does not share state across branches',()=>{
 const initial=createMinuteGame({profile:'basic',walking:true,population:true,minute:540,place:'park'});
 const a=index(),b=index(),original=structuredClone(initial);
 assert.deepEqual(a.refresh(initial,600),{inserted:2,replaced:0,removed:0,unchanged:0});
 b.refresh(initial,600);
 let m=npcActor(initial,'m');m={...m,place:'work',mobility:{...m.mobility,position:{node:'work'}}};
 m=run(m,{type:'activity.start',id:'work',duration:40}).state;
 const working={...initial,population:replaceNpcActor(initial.population,'m',m)};
 assert.equal(a.refresh(working,600).replaced,1);
 assert.equal(a.snapshot().find(x=>x.id==='m').minute,580);
 assert.equal(b.snapshot().find(x=>x.id==='m').minute,540);
 const rebuilt=index();rebuilt.refresh(reload(working),600);
 assert.deepEqual(a.snapshot(),rebuilt.snapshot());assert.deepEqual(a.next(),rebuilt.next());
 assert.equal(a.refresh(working,600).unchanged,2);
 const cancelled=run(npcActor(working,'m'),{type:'activity.cancel'}).state;
 const stopped={...working,population:replaceNpcActor(working.population,'m',cancelled)};
 assert.equal(a.refresh(stopped,600).replaced,1);
 assert.equal(a.snapshot().find(x=>x.id==='m').minute,540);
 assert.equal(a.size,2);
 assert.equal(a.refresh(stopped,540).removed,2);assert.equal(a.next(),null);
 assert.deepEqual(initial,original);
 assert.equal(rebuilt.snapshot().find(x=>x.id==='m').minute,580);
});
test('finite horizon and invalid observation windows cannot leave stale or partial deadlines',()=>{
 let s=createMinuteGame({profile:'basic',walking:true,population:true,minute:MAX_MINUTE-5});
 // The player planner deliberately stops if a whole routine action cannot
 // fit before MAX_MINUTE. Reserve a valid five-minute rest explicitly.
 s=run(s,{type:'activity.start',id:'rest',duration:5}).state;
 const a=index();
 a.refresh(s,MAX_MINUTE);const before=a.snapshot();
 assert.equal(before.length,2);
 assert.throws(()=>a.refresh(s,MAX_MINUTE+1),/INVALID_ACTOR_FRONTIER_WINDOW/);
 assert.throws(()=>a.refresh(s,MAX_MINUTE-6),/INVALID_ACTOR_FRONTIER_WINDOW/);
 assert.deepEqual(a.snapshot(),before);
 const final=benchmarkAdvance(s,5).state;
 assert.equal(final.timeline.minute,MAX_MINUTE);
 assert.equal(a.refresh(final,MAX_MINUTE).removed,2);assert.equal(a.size,0);
});
for(const social of [false,true])test('100 NPC shadow frontiers agree with committed day trace; social='+social,()=>{
 const initial=benchmarkWorld({npcs:100,social,studentJobs:true});
 const whole=benchmarkAdvance(initial,1440),observer=index();
 let state=initial;
 const counts={observations:0,exact:0,minute:0,replan:0,blocked:0,idle:0,paid:0,walk:0,hygiene:0,windowExact:0,replacements:0,unchanged:0};
 for(let from=0;from<1440;from+=15){
  const until=from+15,detail=npcDetailPlan(state),changes=observer.refresh(state,until);
  counts.replacements+=changes.replaced;counts.unchanged+=changes.unchanged;
  const expected=[];
  for(const [lod,ids] of [[0,detail.lod0],[1,detail.lod1]])for(const id of ids)
   expected.push({id,lod,...project(npcActor(state,id),until,{remote:lod===1,automaticHydration:state.automaticHydration===true})});
  expected.sort(compare);
  assert.equal(observer.size,100);
  assert.deepEqual(observer.snapshot(),expected);assert.deepEqual(observer.next(),expected[0]);
  const r=benchmarkAdvance(state,15);
  for(const entry of expected){
   counts.observations++;counts[entry.mode]++;
   if(entry.mode!=='exact')continue;
   counts[entry.kind]++;
   const report=r.npcReports[entry.id];
   // No exact active span can be interrupted by an earlier agenda decision.
   assert.ok(report.decisions.every(d=>d.minute>=entry.minute),entry.id+' replanned before exact frontier');
   assert.ok((report.activityMinutes[entry.activityId]??0)>=entry.minute-from);
   if(entry.minute===until){
    counts.windowExact++;
    assert.equal(report.activityMinutes[entry.activityId],15);
    assert.equal(report.automaticWaterMinutes??0,0);
    if(entry.kind==='paid')assert.equal(report.paid,15);
   }
  }
  state=r.state;
  if(from===705){
   state=reload(state);
   const rebuilt=index();rebuilt.refresh(state,until+15);observer.refresh(state,until+15);
   assert.deepEqual(observer.snapshot(),rebuilt.snapshot());
  }
 }
 assert.equal(counts.observations,9600);
 assert.ok(counts.exact>0&&counts.idle>0&&counts.paid>0&&counts.minute>0&&counts.replan>0);
 assert.deepEqual(state,whole.state);
 console.log('SHADOW_FRONTIERS '+JSON.stringify({npcs:100,social,...counts}));
});

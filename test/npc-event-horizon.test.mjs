import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities} from '../web/application/minute-engine.mjs';
import {npcActor,replaceNpcActor} from '../web/application/minute-population.mjs';
import {npcDetailPlan} from '../web/application/npc-detail.mjs';
import {exactActorHorizon} from '../web/application/actor-event-horizon.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
import {NEED_SCALE} from '../web/domain/minute-needs.mjs';
import {MAX_MINUTE,clockParts} from '../web/domain/clock.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reload=s=>loadMinuteGame(JSON.stringify(s));
function world(minute=540,place='park'){
 const s=createMinuteGame({profile:'basic',walking:true,population:true,minute,place,week:weekOf('rest')});
 for(const id of ['m','f'])s.population.actors[id].week=weekOf('rest');
 return s;
}
function withNpc(s,id,{place='work',activity='work',duration,practicePercent,needs={},moneyCents,params={}}={}){
 let a=npcActor(s,id);
 a.place=place;a.mobility.position={node:place};
 Object.assign(a.needs,needs);
 if(moneyCents!==undefined)a.moneyCents=moneyCents;
 a=run(a,{type:'activity.start',id:activity,...(duration===undefined?{}:{duration}),...(practicePercent===undefined?{}:{practicePercent}),...params}).state;
 return {...s,population:replaceNpcActor(s.population,id,a)};
}
function compare(s,minutes){
 const original=structuredClone(s),bulk=run(s,{type:'routine.advance',minutes});
 let current=s;
 const reports={};
 for(let i=0;i<minutes;i++){
  const r=run(current,{type:'routine.advance',minutes:1});current=r.state;
  if(i===3)current=reload(current);
  for(const [id,p] of Object.entries(r.npcReports)){
   const sum=reports[id]??={elapsed:0,paid:0,practice:0,walkedMeters:0,receipts:[],decisions:[],activityMinutes:{}};
   for(const k of ['elapsed','paid','practice','walkedMeters'])sum[k]+=p[k];
   sum.receipts.push(...p.receipts);sum.decisions.push(...p.decisions);
   for(const [k,v] of Object.entries(p.activityMinutes))sum.activityMinutes[k]=(sum.activityMinutes[k]??0)+v;
   if(p.automaticWaterMinutes)sum.automaticWaterMinutes=(sum.automaticWaterMinutes??0)+p.automaticWaterMinutes;
   if(p.secondaryMinutes){
    sum.secondaryMinutes??={};sum.secondaryPractice=(sum.secondaryPractice??0)+p.secondaryPractice;
    for(const [k,v] of Object.entries(p.secondaryMinutes))sum.secondaryMinutes[k]=(sum.secondaryMinutes[k]??0)+v;
   }
  }
 }
 assert.deepEqual(bulk.state,current);assert.deepEqual(bulk.npcReports,reports);
 assert.deepEqual(s,original);
 return bulk;
}
test('exact horizon is bounded by the current activity, command, midnight and hydration threshold',()=>{
 const s=withNpc(world(1430),'m',{duration:60,needs:{hydration:30*NEED_SCALE+250}});
 const a=npcActor(s,'m'),h=(until,opts)=>exactActorHorizon(a,minuteActivities.work,until,opts);
 assert.deepEqual(h(1490,{remote:true}),{kind:'paid',from:1430,to:1440});
 assert.deepEqual(h(1434,{remote:true}),{kind:'paid',from:1430,to:1434});
 assert.deepEqual(h(1490,{remote:true,automaticHydration:true}),{kind:'paid',from:1430,to:1432});
 assert.equal(h(1490,{remote:false}),null);
 assert.equal(h(1431,{remote:true}),null);
 a.needs.hydration=30*NEED_SCALE-1;
 assert.equal(h(1490,{remote:true,automaticHydration:true}),null);
});
test('remote paid work matches minute commands across midnight, noninteger practice percentages and hydration',()=>{
 let s=world(1430);
 s=withNpc(s,'m',{duration:120,practicePercent:37,needs:{hydration:30*NEED_SCALE+250}});
 s=run(s,{type:'hydration.configure',enabled:true}).state;
 assert.ok(npcDetailPlan(s).lod1.includes('m'));
 const r=compare(s,120),p=r.npcReports.m;
 assert.equal(p.paid,120);assert.equal(p.practice,44);
 assert.equal(p.automaticWaterMinutes,1);assert.equal(p.secondaryMinutes.water,1);
 assert.equal(p.receipts.filter(e=>e.reason==='activity.income').length,120);
 assert.equal(p.receipts[10].reason,'daily.housing');
 assert.equal(npcActor(r.state,'m').moneyCents,'45600');
 assert.equal(npcActor(r.state,'m').timeline.activity,null);
});
test('remote walking retains an intermediate route and only arrives at its exact end, even across midnight',()=>{
 let s=withNpc(world(1435),'m',{place:'home',activity:'travel',params:{destination:'work'}});
 assert.ok(npcDetailPlan(s).lod1.includes('m'));
 const first=compare(s,5),a=npcActor(first.state,'m');
 assert.equal(a.place,null);
 assert.deepEqual(currentWalkingPosition(a),{edge:'home:work',offset:400});
 assert.equal(first.npcReports.m.walkedMeters,400);
 assert.equal(first.npcReports.m.receipts[0].reason,'daily.housing');
 const last=compare(reload(first.state),7);
 assert.equal(npcActor(last.state,'m').place,'work');
 assert.equal(npcActor(last.state,'m').timeline.activity,null);
 assert.equal(last.npcReports.m.walkedMeters,560);
});
test('remote scheduled hygiene commits its discrete benefit and served slot only on completion',()=>{
 const s=world(360);
 const m=s.population.actors.m;
 m.place='home';m.mobility.position={node:'home'};m.week=weekOf('hygiene');m.needs.hygiene=10*NEED_SCALE;
 const first=compare(s,9),a=npcActor(first.state,'m');
 assert.equal(a.timeline.activity.id,'hygiene');assert.equal(a.servedSlot,null);
 assert.equal(a.needs.hygiene,10*NEED_SCALE-900);
 const last=compare(reload(first.state),1),b=npcActor(last.state,'m');
 assert.equal(b.timeline.activity,null);assert.equal(b.servedSlot,clockParts(360).legacyHour);
 assert.equal(b.needs.hygiene,65*NEED_SCALE-1000);
});
test('remote reserved secondary water falls back to minute processing before another exact interval',()=>{
 let s=withNpc(world(),'m',{duration:60,practicePercent:50});
 const a=run(npcActor(s,'m'),{type:'secondary.start',id:'water'}).state;
 s={...s,population:replaceNpcActor(s.population,'m',a)};
 assert.ok(npcDetailPlan(s).lod1.includes('m'));
 assert.equal(exactActorHorizon(a,minuteActivities.work,600,{remote:true}),null);
 const r=compare(s,60);
 assert.deepEqual(r.npcReports.m.secondaryMinutes,{water:1});
 assert.equal(r.npcReports.m.practice,30);assert.equal(r.npcReports.m.paid,60);
});
test('remote paid horizon rejects intermediate overflow before the midnight charge, atomically',()=>{
 const s=withNpc(world(1430),'m',{duration:20,moneyCents:(BigInt(maxMoneyCents)-15n).toString()});
 const original=structuredClone(s),r=executeMinuteCommand(s,{type:'routine.advance',minutes:20});
 assert.equal(r.ok,false);assert.equal(r.code,'NPC_ADVANCE_FAILED:m:MONEY_OVERFLOW');assert.equal(r.state,s);
 assert.deepEqual(s,original);
});
test('world social boundary reconciles a remote arrival before offering a conversation',()=>{
 let s=world(1140,'park');
 const m=s.population.actors.m;m.week=weekOf('rest');m.place='home';m.mobility.position={node:'home'};
 s=withNpc(s,'m',{place:'home',activity:'travel',params:{destination:'park'}});
 s=run(s,{type:'initiative.configure',enabled:true}).state;
 assert.ok(npcDetailPlan(s).lod1.includes('m'));
 const r=run(s,{type:'routine.advance',minutes:60});
 assert.equal(r.code,'INVITATION_PENDING');assert.equal(r.elapsed,15);
 assert.equal(r.state.initiative.pending.npcId,'m');
 assert.equal(npcActor(r.state,'m').place,'park');assert.equal(r.npcReports.m.walkedMeters,880);
 assert.ok(npcDetailPlan(r.state).lod0.includes('m'));
});
test('finite horizon clamps an exact remote work interval without inventing time',()=>{
 const s=withNpc(world(MAX_MINUTE-5),'m',{duration:5});
 const r=compare(s,5);
 assert.equal(r.state.timeline.minute,MAX_MINUTE);assert.equal(r.npcReports.m.paid,5);
});

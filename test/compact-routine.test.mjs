import test from 'node:test';
import assert from 'node:assert/strict';
import {createCompactAgendaPool} from '../web/application/compact-agenda.mjs';
import {compactRoutineResident,compactRoutinePosition,advanceCompactRoutines} from '../web/application/compact-routine.mjs';
import {createMinuteGame,executeMinuteCommand,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
import {minutePlannedAt} from '../web/domain/minute-routines.mjs';
import {NEED_SCALE} from '../web/domain/minute-needs.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
const pool=()=>createCompactAgendaPool(minuteDurations);
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const actor=options=>createMinuteGame({profile:'learning',walking:true,...options});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const convert=(id,s,p)=>{const r=compactRoutineResident(id,s,p,minuteActivities);assert(r);return r;};
const advance=(records,p,to,opts)=>advanceCompactRoutines(records,p,minuteActivities,minuteDurations,to,opts);
const ordinary=(s,minutes,hydration=true)=>run({...s,automaticHydration:hydration},{type:'routine.advance',minutes});
function ledger(entries){
 const sums={};for(const e of entries)sums[e.reason]=(BigInt(sums[e.reason]??'0')+BigInt(e.deltaCents)).toString();return sums;
}
function compare(r,report,expected){
 const s=expected.state;
 assert.equal(r.minute,s.timeline.minute);assert.equal(r.place,s.place);
 assert.deepEqual(r.activity,s.timeline.activity);assert.equal(r.servedSlot,s.servedSlot);
 assert.deepEqual(r.position,s.mobility.position);assert.deepEqual(compactRoutinePosition(r),currentWalkingPosition(s));
 assert.deepEqual(r.needs,s.needs);assert.equal(r.moneyCents,s.moneyCents);assert.equal(r.payrollRemainder,s.payrollRemainder);
 assert.equal(report.elapsed,expected.elapsed);assert.equal(report.paid,expected.paid);
 assert.equal(report.walkedMeters,expected.travelMeters.walk);assert.deepEqual(report.activityMinutes,expected.activityMinutes);
 assert.equal(report.automaticWaterMinutes,expected.automaticWaterMinutes??0);
 assert.equal(report.agendaDecisions,expected.decisions.length);assert.deepEqual(report.ledger,ledger(expected.receipts));
}
test('compact agendas intern identical weeks, preserve every slot and isolate immutable template views',()=>{
 const p=pool(),week=actor().week,copy=structuredClone(week),id=p.intern(week);
 assert.equal(p.intern(copy),id);assert.equal(p.size,1);
 const t=p.template(id);assert(t.runs.length<168);assert(Object.isFrozen(t.week[0]));
 for(let m=0;m<10080;m+=60)assert.equal(p.plannedAt(id,m),minutePlannedAt(copy,m));
 week[0][0]='rest';assert.notEqual(p.intern(week),id);assert.deepEqual(t.week,copy);
 assert.throws(()=>{t.week[0][0]='work';},TypeError);
 assert.throws(()=>p.intern([['sleep']]),/INVALID_COMPACT_AGENDA/);
 assert.equal(p.snapshot().length,2);
});
test('compact walking retains a real intermediate position and reaches the destination only at physical arrival',()=>{
 const s=start(actor({minute:480}),'travel',{destination:'work'}),p=pool(),r=convert('walker',s,p);
 const end=s.timeline.activity.end,mid=481;
 assert(end>mid);
 const partial=advance([r],p,mid);
 compare(partial.residents[0],partial.reports.walker,ordinary(s,1));
 assert.equal(partial.residents[0].place,null);
 const complete=advance([r],p,end);
 compare(complete.residents[0],complete.reports.walker,ordinary(s,end-480));
 assert.equal(complete.residents[0].place,'work');assert.equal(complete.residents[0].activity,null);
 assert.equal(complete.metrics.frontierDispatches,1);
});
test('compact paid work schedules automatic water at strict threshold and carries exact cents across midnight',()=>{
 const s=start(actor({minute:1395,place:'work'}),'work',{duration:90,practicePercent:37});
 s.needs.hydration=30*NEED_SCALE+2500;s.payrollRemainder=17;
 const p=pool(),r=convert('worker',s,p),out=advance([r],p,1485);
 compare(out.residents[0],out.reports.worker,ordinary(s,90));
 assert(out.reports.worker.automaticWaterMinutes>0);assert.equal(out.reports.worker.paid,90);
 assert.equal(out.reports.worker.ledger['daily.housing'],'-1200');assert(out.metrics.frontierDispatches<90);
 const disabled=advance([r],p,1485,{automaticHydration:false});
 compare(disabled.residents[0],disabled.reports.worker,ordinary(s,90,false));
});
test('scheduled meal and hygiene charge/restore only at completion and retain served slot after splitting',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('rest'));for(const d of week){d[6]='eat';d[7]='hygiene';}
 const s=actor({minute:360,week}),p=pool(),r=convert('care',s,p);
 s.needs.satiety=120000;r.needs.satiety=120000;
 const a=advance([r],p,370),b=advance([r],p,480);
 assert.equal(a.residents[0].moneyCents,r.moneyCents);assert.equal(a.residents[0].activity.id,'eat');
 compare(b.residents[0],b.reports.care,ordinary(s,120));
 const tail=advance(JSON.parse(JSON.stringify(a.residents)),p,480);
 assert.deepEqual(tail.residents,b.residents);
 assert.equal(b.reports.care.ledger['activity.cost'],'-300');
 assert.equal(b.residents[0].servedSlot,7);
});
test('unsupported secondary and unsafe monetary advance are rejected without publishing partial changes',()=>{
 const p=pool(),s=start(actor({place:'work'}),'work',{duration:60});
 const busy=run(s,{type:'secondary.start',id:'water'}).state;
 assert.equal(compactRoutineResident('busy',busy,p,minuteActivities),null);
 s.moneyCents=maxMoneyCents;
 const r=convert('rich',s,p),before=structuredClone(r);
 assert.throws(()=>advance([r],p,15),{code:'MONEY_OVERFLOW'});
 assert.deepEqual(r,before);
 assert.throws(()=>advance([r,r],p,15),/INVALID_COMPACT_COHORT/);
});
test('100 real resident agendas advance through a shared event calendar for one independent day with exact retained fields and totals',()=>{
 const world=benchmarkWorld({npcs:100,studentJobs:true}),ids=activePopulationIds(world.population),p=pool();
 const actors=ids.map(id=>npcActor(world,id)),records=actors.map((s,i)=>convert(ids[i],s,p));
 const before=structuredClone(records),out=advance(records,p,1440);
 for(let i=0;i<ids.length;i++)compare(out.residents[i],out.reports[ids[i]],ordinary(actors[i],1440));
 assert.deepEqual(records,before);assert.equal(out.metrics.peakPending,100);assert(p.size<100);
 assert(out.metrics.frontierDispatches>0&&out.metrics.frontierDispatches<9600);
 const total=Object.values(out.reports).reduce((n,r)=>n+r.elapsed,0);assert.equal(total,144000);
 console.log('HYBRID_COMPACT_ROUTINE '+JSON.stringify({npcs:100,minutes:1440,templates:p.size,templateRuns:p.snapshot().reduce((n,t)=>n+t.runs.length,0),
  denseSlotsWithoutSharing:16800,frontierDispatches:out.metrics.frontierDispatches,agendaDecisions:out.metrics.agendaDecisions,peakPending:out.metrics.peakPending,
  retainedRecordBytes:Buffer.byteLength(JSON.stringify(out.residents)),templateBytes:Buffer.byteLength(JSON.stringify(p.snapshot())),
  scope:'independent pedestrian routines; no social matching, learning or integrated speedup'}));
});

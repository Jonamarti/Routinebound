// #38 L3a: integrated multi-week soak, independent daily/weekly replay.
// Each worker keeps only one current world and bounded command reports.
// Timings are informational; deterministic conservation is the gate.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {spawnSync} from 'node:child_process';
import {cpus} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {benchmarkWorld,benchmarkAdvance} from './benchmark-minute.mjs';
import {loadMinuteGame,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {npcPairKey,npcSocialHistories,npcSocialSessions} from '../web/domain/npc-social-state.mjs';
import {relationshipKey} from '../web/domain/relationships.mjs';
import {economyRules} from '../web/domain/economy.mjs';
import {NEED_SCALE} from '../web/domain/minute-needs.mjs';

const dayMinutes=1440;
const script=fileURLToPath(import.meta.url);
const round=n=>Math.round(n*1000)/1000;
const sum=values=>values.reduce((a,b)=>a+b,0);
const sorted=x=>Array.isArray(x)?x.map(sorted):x&&typeof x==='object'?
 Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(sorted(x))).digest('hex');
const isCheckpoint=day=>day===1||day%7===0;
function optionsValid({npcs,social,studentJobs=false,days,chunkDays}){
 assert([10,25,50,100].includes(npcs),'NPC count must be 10, 25, 50 or 100');
 assert.equal(typeof social,'boolean');
 assert.equal(typeof studentJobs,'boolean');assert(!studentJobs||npcs>=25,'Student employment requires at least 25 NPCs');
 assert(npcs<50||studentJobs,'The 50/100-NPC fixture requires student employment');
 assert(Number.isSafeInteger(days)&&days>=1&&days<=28,'Days must be 1..28');
 assert([1,7].includes(chunkDays),'Chunk days must be 1 or 7');
}
function newActor(actor){
 return {initial:BigInt(actor.moneyCents),balance:BigInt(actor.moneyCents),minimum:BigInt(actor.moneyCents),
  income:0n,expenses:0n,receipts:0,housingCharges:0,paid:0,practice:0,secondaryPractice:0,
  water:0,walkedMeters:0,elapsed:0,activities:{},secondary:{},trace:createHash('sha256')};
}
function addMinutes(target,source={}){
 for(const [id,n] of Object.entries(source)){
  assert(Number.isSafeInteger(n)&&n>=0,'Invalid activity count');
  target[id]=(target[id]??0)+n;
 }
}
function creditActor(stats,before,after,report,minutes,walkedMeters){
 assert.equal(stats.balance.toString(),before.moneyCents);
 assert.equal(report.elapsed,minutes);
 assert.equal(sum(Object.values(report.activityMinutes)),minutes);
 assert(report.paid>=0&&report.paid<=minutes);
 assert(report.practice>=0&&report.practice+(report.secondaryPractice??0)<=minutes);
 assert(sum(Object.values(report.secondaryMinutes??{}))<=minutes);
 assert((report.automaticWaterMinutes??0)<=(report.secondaryMinutes?.water??0));
 stats.elapsed+=minutes;stats.paid+=report.paid;stats.practice+=report.practice;
 stats.secondaryPractice+=report.secondaryPractice??0;stats.water+=report.automaticWaterMinutes??0;
 stats.walkedMeters+=walkedMeters;
 addMinutes(stats.activities,report.activityMinutes);addMinutes(stats.secondary,report.secondaryMinutes);
 for(const entry of report.receipts){
  const delta=BigInt(entry.deltaCents);
  assert.equal(entry.beforeCents,stats.balance.toString(),'Receipt starting balance mismatch');
  stats.balance+=delta;
  assert.equal(entry.afterCents,stats.balance.toString(),'Receipt ending balance mismatch');
  if(delta>=0n)stats.income+=delta;else stats.expenses-=delta;
  if(stats.balance<stats.minimum)stats.minimum=stats.balance;
  if(entry.reason==='daily.housing'){
   assert.equal(delta,-BigInt(economyRules.dailyHousing));
   stats.housingCharges++;
  }
  stats.receipts++;
  stats.trace.update(JSON.stringify(sorted(entry))+'\n');
 }
 assert.equal(stats.balance.toString(),after.moneyCents);
 assert.equal(stats.initial+stats.income-stats.expenses,stats.balance);
}
function actorSummary(a){
 return {initialCents:a.initial.toString(),balanceCents:a.balance.toString(),minimumCents:a.minimum.toString(),
  incomeCents:a.income.toString(),expenseCents:a.expenses.toString(),receipts:a.receipts,housingCharges:a.housingCharges,
  paid:a.paid,practice:a.practice,secondaryPractice:a.secondaryPractice,automaticWater:a.water,
  walkedMeters:a.walkedMeters,elapsed:a.elapsed,activities:a.activities,secondary:a.secondary,
  receiptFingerprint:a.trace.copy().digest('hex')};
}
function memory(sampleMemory){
 if(!sampleMemory)return null;
 assert.equal(typeof globalThis.gc,'function','Worker requires --expose-gc');
 globalThis.gc();
 const m=process.memoryUsage();
 return {heapUsedBytes:m.heapUsed,rssBytes:m.rss,peakRssKiB:process.resourceUsage().maxRSS};
}
function checkpoint(state,stats,pairs,day,{advanceMs,reloadMs,validationMs,cpuUserUs,cpuSystemUs},sampleMemory){
 const entries=[['p',state],...activePopulationIds(state.population).map(id=>[id,npcActor(state,id)])];
 const histories=npcSocialHistories(state.npcSocial),active=npcSocialSessions(state.npcSocial);
 assert.equal(histories.length,pairs.size);
 for(const h of histories){
  const p=pairs.get(npcPairKey(...h.participants));
  assert(p,'Pair history has no completed session');
  assert.deepEqual({sessions:h.sessions,minutes:h.minutes,firstMinute:h.firstMinute,lastMinute:h.lastMinute},p);
  for(const [from,to] of [h.participants,[...h.participants].reverse()])
   assert(Object.hasOwn(state.relationships.edges,relationshipKey(from,to)),'Missing relationship edge');
 }
 assert(!state.encounters?.active&&Object.keys(state.encounters?.history??{}).length===0);
 const edges=Object.keys(state.relationships.edges).length;
 assert.equal(edges,4+histories.length*2);
 assert.equal(sum([...stats.values()].map(a=>a.activities.conversation??0)),
  2*(sum(histories.map(h=>h.minutes))+sum(active.map(a=>state.timeline.minute-a.start))));
 const actorRows=entries.map(([id,actor])=>{
  const a=stats.get(id);
  assert.equal(actor.timeline.minute,day*dayMinutes);assert.equal(a.elapsed,day*dayMinutes);
  assert.equal(a.housingCharges,day);
  return [id,actorSummary(a)];
 });
 const actorTraces=Object.fromEntries(actorRows);
 const actors=entries.length;
 const amounts=entries.map(([,a])=>BigInt(a.moneyCents));
 const min=values=>values.reduce((a,b)=>a<b?a:b);
 const negative=entries.filter(([,a])=>BigInt(a.moneyCents)<0n);
 const lowNeeds=entries.filter(([,a])=>['energy','satiety','hydration','hygiene'].some(k=>a.needs[k]<15*NEED_SCALE));
 const students=entries.filter(([id])=>id!=='p'&&npcIdentity(id)?.job==='Estudiante');
 const raw=JSON.stringify(state);
 return {day,minute:state.timeline.minute,actors,actorMinutes:actors*state.timeline.minute,
  stateFingerprint:fingerprint(state),traceFingerprint:fingerprint({actors:actorTraces,pairs:Object.fromEntries(pairs)}),
  saveBytes:Buffer.byteLength(raw),historyBytes:Buffer.byteLength(JSON.stringify(state.npcSocial?.history??null)),
  relationshipBytes:Buffer.byteLength(JSON.stringify(state.relationships)),
  completedSessions:sum(histories.map(h=>h.sessions)),completedMinutes:sum(histories.map(h=>h.minutes)),
  distinctPairs:histories.length,relationshipEdges:edges,activeSessions:active.length,
  paidMinutes:sum([...stats.values()].map(a=>a.paid)),receipts:sum([...stats.values()].map(a=>a.receipts)),
  studentPaidMinutes:sum(students.map(([id])=>stats.get(id).paid)),
  studentStudyMinutes:sum(students.map(([id])=>stats.get(id).activities.study??0)),
  studentIncomeCents:students.reduce((n,[id])=>n+stats.get(id).income,0n).toString(),
  studentMinBalanceCents:min(students.map(([,a])=>BigInt(a.moneyCents))).toString(),
  totalBalanceCents:amounts.reduce((a,b)=>a+b,0n).toString(),
  minBalanceCents:min(amounts).toString(),lowestObservedBalanceCents:min([...stats.values()].map(a=>a.minimum)).toString(),
  negativeBalances:negative.length,negativeStudents:negative.filter(([id])=>npcIdentity(id)?.job==='Estudiante').length,
  minHealth:round(Math.min(...entries.map(([,a])=>a.needs.health))/NEED_SCALE),
  zeroHealth:entries.filter(([,a])=>a.needs.health===0).length,
  actorsWithCriticalNeed:lowNeeds.length,
  advanceMs:round(advanceMs),reloadMs:round(reloadMs),validationMs:round(validationMs),cpuUserUs,cpuSystemUs,
  memory:memory(sampleMemory)};
}

export function runMinuteSoak({npcs=25,social=true,studentJobs=false,days=28,chunkDays=1,sampleMemory=false}={}){
 optionsValid({npcs,social,studentJobs,days,chunkDays});
 let state=benchmarkWorld({npcs,social,studentJobs});
 const ids=activePopulationIds(state.population);
 assert.equal(ids.length,npcs);
 const stats=new Map([['p',newActor(state)],...ids.map(id=>[id,newActor(npcActor(state,id))])]);
 const pairs=new Map(),checkpoints=[],dailyObservations=[];
 let advanceMs=0,reloadMs=0,validationMs=0,cpuUserUs=0,cpuSystemUs=0;
 const initialMemory=memory(sampleMemory);
 for(let start=0;start<days;){
  const end=Math.min(days,start+chunkDays),minutes=(end-start)*dayMinutes;
  try{
   const cpu=process.cpuUsage(),t=performance.now();
   let r=benchmarkAdvance(state,minutes);
   advanceMs+=performance.now()-t;
   const used=process.cpuUsage(cpu);cpuUserUs+=used.user;cpuSystemUs+=used.system;
   assert.equal(r.state.timeline.minute,end*dayMinutes);
   assert.deepEqual(activePopulationIds(r.state.population),ids);
   creditActor(stats.get('p'),state,r.state,r,minutes,r.travelMeters.walk??0);
   for(const id of ids)creditActor(stats.get(id),npcActor(state,id),npcActor(r.state,id),r.npcReports[id],minutes,r.npcReports[id].walkedMeters);
   for(const a of r.npcEncountersCompleted??[]){
    const key=npcPairKey(...a.participants),p=pairs.get(key)??{sessions:0,minutes:0,firstMinute:a.start,lastMinute:a.start};
    assert(a.end<=r.state.timeline.minute&&a.end>state.timeline.minute&&a.end-a.start===a.minutes);
    assert(a.start>=p.lastMinute);
    p.sessions++;p.minutes+=a.minutes;p.lastMinute=a.end;pairs.set(key,p);
   }
   if(!social)assert.equal(pairs.size,0);
   const v=performance.now();validateMinuteGame(r.state);validationMs+=performance.now()-v;
   const b=performance.now(),next=loadMinuteGame(JSON.stringify(r.state));
   assert.deepEqual(next,r.state,'Save/reload changed the committed state');
   reloadMs+=performance.now()-b;
   state=next;r=null;
   const c=checkpoint(state,stats,pairs,end,{advanceMs,reloadMs,validationMs,cpuUserUs,cpuSystemUs},sampleMemory);
   if(isCheckpoint(end)||end===days)checkpoints.push(c);
   if(chunkDays===1)dailyObservations.push({day:end,minHealth:c.minHealth,zeroHealth:c.zeroHealth,
    negativeBalances:c.negativeBalances,negativeStudents:c.negativeStudents,actorsWithCriticalNeed:c.actorsWithCriticalNeed,
    saveBytes:c.saveBytes,distinctPairs:c.distinctPairs,completedSessions:c.completedSessions,memory:c.memory});
   start=end;
  }catch(e){throw new Error('Soak '+npcs+' NPC, social='+social+', days '+start+'..'+end+': '+e.message,{cause:e});}
 }
 return {npcs,actors:npcs+1,social,studentJobs,days,chunkDays,initialMemory,checkpoints,dailyObservations};
}
export function verifySoakParity(daily,weekly){
 assert.equal(daily.npcs,weekly.npcs);assert.equal(daily.social,weekly.social);assert.equal(daily.studentJobs,weekly.studentJobs);assert.equal(daily.days,weekly.days);
 assert.equal(daily.chunkDays,1);assert.equal(weekly.chunkDays,7);
 const days=[];
 for(const a of weekly.checkpoints){
  const b=daily.checkpoints.find(c=>c.day===a.day);
  assert(b,'Missing daily checkpoint '+a.day);
  for(const key of ['stateFingerprint','traceFingerprint','actorMinutes','saveBytes','historyBytes','relationshipBytes',
   'completedSessions','completedMinutes','distinctPairs','relationshipEdges','paidMinutes','receipts','totalBalanceCents',
   'studentPaidMinutes','studentStudyMinutes','studentIncomeCents','studentMinBalanceCents',
   'minBalanceCents','lowestObservedBalanceCents','negativeBalances','negativeStudents','minHealth','zeroHealth','actorsWithCriticalNeed'])
   assert.equal(a[key],b[key],'Replay mismatch at day '+a.day+': '+key);
  days.push(a.day);
 }
 assert.equal(days.at(-1),daily.days);
 return days;
}
function cliOptions(argv){
 const o={days:28,npcs:25,social:'both',studentJobs:false,worker:false,chunkDays:1};
 const seen=new Set();
 for(const a of argv){
  if(a==='--worker'){assert(!o.worker,'Duplicate worker');o.worker=true;continue;}
  const m=/^--(days|npcs|social|student-jobs|chunk-days)=(.+)$/.exec(a);
  assert(m,'Invalid soak argument: '+a);
  const [,key,value]=m;assert(!seen.has(key),'Duplicate argument: '+key);seen.add(key);
  if(key==='social'){assert(['on','off','both'].includes(value),'Invalid social policy');o.social=value;}
  else if(key==='student-jobs'){assert(['on','off'].includes(value),'Invalid employment policy');o.studentJobs=value==='on';}
  else{assert(/^\d+$/.test(value),'Invalid integer');o[key==='chunk-days'?'chunkDays':key]=Number(value);}
 }
 assert(o.worker?o.social!=='both':!seen.has('chunk-days'),'Invalid worker/parent options');
 optionsValid({...o,social:o.social==='on'});
 return o;
}
function child({npcs,social,studentJobs,days,chunkDays}){
 const r=spawnSync(process.execPath,['--expose-gc',script,'--worker','--npcs='+npcs,'--social='+(social?'on':'off'),
  '--days='+days,'--chunk-days='+chunkDays,'--student-jobs='+(studentJobs?'on':'off')],{encoding:'utf8',timeout:120_000,maxBuffer:4*1024*1024});
 if(r.error)throw r.error;
 assert.equal(r.status,0,r.stderr||r.stdout);
 return JSON.parse(r.stdout);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const o=cliOptions(process.argv.slice(2));
 if(o.worker)console.log(JSON.stringify(runMinuteSoak({...o,social:o.social==='on',sampleMemory:true})));
 else{
  console.log('SOAK_ENV '+JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,
   cpuModel:cpus()[0]?.model,days:o.days,npcs:o.npcs,policies:o.social,studentJobs:o.studentJobs,
   units:{memory:'bytes except peakRssKiB',timings:'cumulative per-worker command/validation/reload phases'}}));
  for(const social of o.social==='both'?[false,true]:[o.social==='on']){
   const daily=child({...o,social,chunkDays:1}),weekly=child({...o,social,chunkDays:7});
   const verifiedDays=verifySoakParity(daily,weekly);
   if(o.studentJobs&&o.days===28){
    const last=daily.checkpoints.at(-1);
    // Acceptance applies only to this healthy, funded default fixture,
    // not to every possible starting balance or individual history.
    assert.equal(last.negativeStudents,0,'Default student employment fixture ends in debt');
    assert.equal(last.zeroHealth,0,'Default student employment fixture has zero-health actors');
    const students=o.npcs===100?49:o.npcs===50?24:12,minimum=students*4*18*60;
    assert(last.studentPaidMinutes>=minimum,'Student wage hours below fixture floor');
    assert(last.studentStudyMinutes>=minimum,'Student study hours below fixture floor');
    assert.equal(BigInt(last.studentIncomeCents),BigInt(last.studentPaidMinutes)*15n,'Student wage ledger mismatch');
    if(o.npcs>=50)assert.equal(last.actorsWithCriticalNeed,0,'Critical needs in the healthy expanded reference fixture');
    console.log('SOAK_EMPLOYMENT_ACCEPTANCE '+JSON.stringify({npcs:o.npcs,social,studentPaidMinutes:last.studentPaidMinutes,studentStudyMinutes:last.studentStudyMinutes,studentIncomeCents:last.studentIncomeCents,negativeStudents:last.negativeStudents,minHealth:last.minHealth}));
   }
   for(const c of daily.checkpoints)console.log('SOAK_CHECKPOINT '+JSON.stringify({npcs:o.npcs,social,studentJobs:o.studentJobs,chunkDays:1,...c}));
   for(const c of weekly.checkpoints)console.log('SOAK_CHECKPOINT '+JSON.stringify({npcs:o.npcs,social,studentJobs:o.studentJobs,chunkDays:7,...c}));
   console.log('SOAK_DAILY_OBSERVATIONS '+JSON.stringify({npcs:o.npcs,social,studentJobs:o.studentJobs,observations:daily.dailyObservations}));
   console.log('SOAK_PARITY '+JSON.stringify({npcs:o.npcs,social,studentJobs:o.studentJobs,verifiedDays,stateFingerprint:daily.checkpoints.at(-1).stateFingerprint,traceFingerprint:daily.checkpoints.at(-1).traceFingerprint}));
  }
 }
}

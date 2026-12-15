// #38 H3b: empirical accuracy calibration of actual reduced learning.
// Compare independently evolved detailed and compact individuals after
// every daily promotion. Never seed the reduced actor from the oracle.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
import {detailedFixture} from './compare-compact-routine.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {skillKeys} from '../web/domain/learning.mjs';

// Provisional acceptance budgets in points on the 0..100 scale.
// Observed test limits, not a proof of error for arbitrary lifetimes.
export const calibrationBudget=Object.freeze({skill:0.5,memory:0.5});
const withoutLearning=({skills,memory,idle,...rest})=>rest;
const ledger=entries=>{
 const totals={};for(const e of entries)totals[e.reason]=(BigInt(totals[e.reason]??'0')+BigInt(e.deltaCents)).toString();
 return totals;
};
const round=n=>Math.round(n*1e6)/1e6;
export function calibrateCompactLearning({npcs=100,days=28,seedSkills=true}={}){
 assert(Number.isSafeInteger(days)&&days>=1&&days<=28&&typeof seedSkills==='boolean');
 let actors=detailedFixture(npcs);
 if(seedSkills)for(let i=0;i<actors.length;i++)for(let j=0;j<skillKeys.length;j++){
  const k=skillKeys[j],s=actors[i].state;
  s.skills[k]=((i*37+j*19)%101);
  s.memory[k]=Math.min(100,s.skills[k]+(i*13+j*23)%40);
  s.idle[k]=(i*199+j*4319)%12000;
 }
 const lab=createHybridTransitionLab({learningMode:'reduced'});
 for(const {id,state} of actors){lab.register(id,state);lab.demote(id);}
 const totals={samples:0,skillErrorSum:0,memoryErrorSum:0,maxSkillError:0,maxMemoryError:0,idleMismatches:0,
  maxSkillCase:null,maxMemoryCase:null,spans:0,blocks:0,exactPracticeMinutes:0,practicedMinutes:0};
 const perSkill=Object.fromEntries(skillKeys.map(k=>[k,{maxSkillError:0,maxMemoryError:0,skillErrorSum:0,memoryErrorSum:0,samples:0}]));
 const checkpoints=[],trace=createHash('sha256');let detailedMs=0,compactMs=0,transitionMs=0;
 for(let day=1;day<=days;day++){
  let start=performance.now();
  const ordinary=actors.map(({id,state})=>{
   const r=executeMinuteCommand(state,{type:'routine.advance',minutes:1440});
   assert(r.ok,id+' '+r.code);assert.equal(r.elapsed,1440);return {id,result:r};
  });
  detailedMs+=performance.now()-start;
  start=performance.now();const out=lab.advanceCompact(day*1440);compactMs+=performance.now()-start;
  for(const k of ['spans','blocks','exactPracticeMinutes','practicedMinutes'])totals[k]+=out.metrics.learning[k];
  const next=[];let dailyMaxSkill=0,dailyMaxMemory=0;
  for(const {id,result:r} of ordinary){
   start=performance.now();const promoted=lab.promote(id);transitionMs+=performance.now()-start;
   const expected=r.state,report=out.reports[id];
   assert.deepEqual(withoutLearning(promoted),withoutLearning(expected),'Nonlearning mismatch '+id+' day '+day);
   assert.equal(report.elapsed,r.elapsed);assert.equal(report.paid,r.paid);
   assert.equal(report.walkedMeters,r.travelMeters.walk);assert.deepEqual(report.activityMinutes,r.activityMinutes);
   assert.equal(report.automaticWaterMinutes,r.automaticWaterMinutes??0);
   assert.equal(report.agendaDecisions,r.decisions.length);assert.deepEqual(report.ledger,ledger(r.receipts));
   for(const k of skillKeys){
    const se=Math.abs(promoted.skills[k]-expected.skills[k]),me=Math.abs(promoted.memory[k]-expected.memory[k]);
    totals.samples++;totals.skillErrorSum+=se;totals.memoryErrorSum+=me;
    const s=perSkill[k];s.samples++;s.skillErrorSum+=se;s.memoryErrorSum+=me;
    s.maxSkillError=Math.max(s.maxSkillError,se);s.maxMemoryError=Math.max(s.maxMemoryError,me);
    dailyMaxSkill=Math.max(dailyMaxSkill,se);dailyMaxMemory=Math.max(dailyMaxMemory,me);
    if(se>totals.maxSkillError){totals.maxSkillError=se;totals.maxSkillCase={id,day,skill:k};}
    if(me>totals.maxMemoryError){totals.maxMemoryError=me;totals.maxMemoryCase={id,day,skill:k};}
    if(promoted.idle[k]!==expected.idle[k])totals.idleMismatches++;
   }
   assert.deepEqual(promoted.idle,expected.idle,'Idle anchor mismatch '+id+' day '+day);
   trace.update(JSON.stringify([id,day,promoted.skills,promoted.memory,promoted.idle]));
   // Demote the promoted reduced actor, not the detailed reference.
   start=performance.now();lab.demote(id);transitionMs+=performance.now()-start;
   next.push({id,state:loadMinuteGame(JSON.stringify(expected))});
  }
  actors=next;checkpoints.push({day,maxSkillError:round(dailyMaxSkill),maxMemoryError:round(dailyMaxMemory)});
 }
 const {skillErrorSum,memoryErrorSum,...summary}=totals;
 const result={npcs,days,seedSkills,...summary,maxSkillError:round(totals.maxSkillError),maxMemoryError:round(totals.maxMemoryError),
  meanSkillError:round(skillErrorSum/totals.samples),meanMemoryError:round(memoryErrorSum/totals.samples),
  perSkill:Object.fromEntries(Object.entries(perSkill).map(([k,s])=>[k,{samples:s.samples,maxSkillError:round(s.maxSkillError),maxMemoryError:round(s.maxMemoryError),
   meanSkillError:round(s.skillErrorSum/s.samples),meanMemoryError:round(s.memoryErrorSum/s.samples)}])),
  budget:calibrationBudget,traceFingerprint:trace.digest('hex'),checkpoints,
  detailedMs:round(detailedMs),compactAdvanceMs:round(compactMs),promotionDemotionMs:round(transitionMs),
  scope:'independent resident learning calibration; timings unpaired and informational; no shared encounters'};
 // Emit the measured errors before an out-of-budget CI failure.
 return {...result,accepted:totals.maxSkillError<=calibrationBudget.skill&&totals.maxMemoryError<=calibrationBudget.memory&&totals.idleMismatches===0};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const options={};
 for(const a of process.argv.slice(2)){
  const m=/^--(npcs|days|seedSkills)=(\d+|true|false)$/.exec(a);assert(m,'Invalid calibration argument');
  options[m[1]]=m[1]==='seedSkills'?(assert(['true','false'].includes(m[2])),m[2]==='true'):Number(m[2]);
 }
 const result=calibrateCompactLearning(options);
 console.log('HYBRID_LEARNING_CALIBRATION '+JSON.stringify(result));
 assert(result.accepted,'Reduced learning exceeded provisional error budget');
}

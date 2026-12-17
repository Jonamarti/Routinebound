// Reproducible, informational benchmark of the real minute engine.
// No timing assertion: CI hardware and Node JIT/GC variance are not semantics.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {npcWeek,activePopulationIds} from '../web/application/minute-population.mjs';

const check=(ok,message)=>{if(!ok)throw new Error(message);};
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const round=value=>Math.round(value*1000)/1000;
const median=values=>{const sorted=[...values].sort((a,b)=>a-b),n=sorted.length;return n%2?sorted[n>>1]:(sorted[n/2-1]+sorted[n/2])/2;};
const run=(state,command)=>{
 const r=executeMinuteCommand(state,command);
 check(r.ok,r.code+': '+r.error);
 return r;
};
export function benchmarkWorld({npcs=0,social=false,studentJobs=false}={}){
 check([0,2,4,10,25,50,100,250,500,1000].includes(npcs)&&(!social||npcs>0)&&typeof studentJobs==='boolean'&&(!studentJobs||npcs>=25)&&(npcs<50||studentJobs),'Invalid world fixture');
 let s=createMinuteGame({profile:'learning',walking:true,food:true,population:npcs>0});
 if(npcs>=4)s=run(s,{type:'neighborhood.enable'}).state;
 if(npcs>=10)s=run(s,{type:'neighborhood.generate'}).state;
 if(npcs>=25)s=run(s,{type:'neighborhood.expandDistrict'}).state;
 if(studentJobs)s=run(s,{type:'studentEmployment.enable'}).state;
 if(npcs>=50)s=run(s,{type:'neighborhood.expandCity'}).state;
 if(npcs>=100)s=run(s,{type:'neighborhood.expandUrban'}).state;
 if(npcs>100)s=run(s,{type:'neighborhood.expandScale',target:npcs}).state;
 s=run(s,{type:'hydration.configure',enabled:true}).state;
 if(social)s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 return s;
}
function verifyAdvance(s,r,minutes){
 check(r.elapsed===minutes&&r.state.timeline.minute-s.timeline.minute===minutes,'Incomplete benchmark interval');
 check(Object.values(r.activityMinutes).reduce((a,b)=>a+b,0)===minutes,'Player time mismatch');
 check(r.receipts.reduce((n,x)=>n+BigInt(x.deltaCents),0n)===BigInt(r.state.moneyCents)-BigInt(s.moneyCents),'Player ledger mismatch');
 for(const id of activePopulationIds(s.population)){
  const report=r.npcReports[id];
  check(report.elapsed===minutes&&Object.values(report.activityMinutes).reduce((a,b)=>a+b,0)===minutes,'NPC time mismatch');
  check(report.receipts.reduce((n,x)=>n+BigInt(x.deltaCents),0n)===BigInt(r.state.population.actors[id].moneyCents)-BigInt(s.population.actors[id].moneyCents),'NPC ledger mismatch');
 }
}
export function benchmarkAdvance(initial,minutes){
 const result=run(initial,{type:'routine.advance',minutes});
 verifyAdvance(initial,result,minutes);
 return result;
}
function measure(fn,repeats,iterations=1){
 const samples=[];
 for(let i=0;i<repeats;i++){
  const start=performance.now();
  for(let j=0;j<iterations;j++)fn();
  samples.push((performance.now()-start)/iterations);
 }
 return {medianMs:round(median(samples)),minMs:round(Math.min(...samples)),maxMs:round(Math.max(...samples))};
}
export function benchmarkIntegrated({npcs=0,social=false,studentJobs=false,minutes=1440,repeats=3,componentIterations=50}={}){
 const initial=benchmarkWorld({npcs,social,studentJobs});
 // Warm the same engine and validate exact deterministic state + reports,
 // including all receipts, practice, routes, food and social reservations.
 const expected=benchmarkAdvance(initial,minutes),fingerprint=digest(expected),initialHash=digest(initial);
 const times=[];
 for(let i=0;i<repeats;i++){
  const start=performance.now(),r=run(initial,{type:'routine.advance',minutes});
  times.push(performance.now()-start);
  verifyAdvance(initial,r,minutes);
  assert.equal(digest(r),fingerprint);
  assert.equal(digest(initial),initialHash);
 }
 const state=expected.state,raw=JSON.stringify(state);
 assert.deepEqual(loadMinuteGame(raw),state);
 assert.deepEqual(structuredClone(state),state);
 const elapsedMs=median(times),actorMinutes=(npcs+1)*minutes;
 return {scenario:'integrated',npcs,actors:npcs+1,social,...(studentJobs?{studentJobs:true}:{}),minutes,actorMinutes,
  advanceMs:round(elapsedMs),advanceMinMs:round(Math.min(...times)),advanceMaxMs:round(Math.max(...times)),
  actorMinutesPerSecond:Math.round(actorMinutes/(elapsedMs/1000)),
  validation:measure(()=>validateMinuteGame(state),repeats,componentIterations),
  clone:measure(()=>structuredClone(state),repeats,componentIterations),
  serialization:measure(()=>JSON.stringify(state),repeats,componentIterations),
  load:measure(()=>loadMinuteGame(raw),repeats,componentIterations),
  saveBytes:Buffer.byteLength(raw),paid:expected.paid,meetings:expected.npcEncountersCompleted?.length??0,
  relationshipEdges:Object.keys(state.relationships?.edges??{}).length,fingerprint};
}
export function independentActorFixture(count){
 check(Number.isSafeInteger(count)&&count>=1&&count<=256,'Invalid independent actor count');
 const ids=['m','f','n1','n2'];
 return Array.from({length:count},(_,i)=>{
  const s=createMinuteGame({profile:'learning',walking:true,week:npcWeek(ids[i%ids.length])});
  return run(s,{type:'hydration.configure',enabled:true}).state;
 });
}
// Same real engine for independent actors, not a joined city simulation.
// Useful to estimate the full-fidelity actor kernel, but excludes shared
// matching/reservation, integrated world validation and population storage.
export function benchmarkIndependent({count=32,minutes=1440,repeats=3}={}){
 const actors=independentActorFixture(count);
 const initialHash=digest(actors);
 const pass=()=>actors.map(s=>run(s,{type:'routine.advance',minutes}));
 const expected=pass();for(let i=0;i<count;i++)verifyAdvance(actors[i],expected[i],minutes);
 const fingerprint=digest(expected),times=[];
 for(let i=0;i<repeats;i++){
  const start=performance.now(),results=pass();times.push(performance.now()-start);
  for(let j=0;j<count;j++)verifyAdvance(actors[j],results[j],minutes);
  assert.equal(digest(results),fingerprint);assert.equal(digest(actors),initialHash);
 }
 const elapsedMs=median(times),actorMinutes=count*minutes;
 return {scenario:'independent',actors:count,minutes,actorMinutes,
  advanceMs:round(elapsedMs),advanceMinMs:round(Math.min(...times)),advanceMaxMs:round(Math.max(...times)),
  actorMinutesPerSecond:Math.round(actorMinutes/(elapsedMs/1000)),
  saveBytes:Buffer.byteLength(JSON.stringify(expected.map(r=>r.state))),
  paid:expected.reduce((n,r)=>n+r.paid,0),fingerprint};
}
function options(argv){
 const o={days:1,repeats:3,independent:32};
 for(const arg of argv){
  const m=/^--(days|repeats|independent)=(\d+)$/.exec(arg);
  check(m,'Usage: benchmark-minute.mjs [--days=1..7] [--repeats=1..9] [--independent=1..256]');
  o[m[1]]=Number(m[2]);
 }
 check(o.days>=1&&o.days<=7&&o.repeats>=1&&o.repeats<=9&&o.independent>=1&&o.independent<=256,'Invalid benchmark limits');
 return o;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const o=options(process.argv.slice(2)),minutes=o.days*1440;
 console.log('BENCHMARK_ENV '+JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,days:o.days,repeats:o.repeats,independent:o.independent}));
 for(const fixture of [{npcs:0},{npcs:2},{npcs:4},{npcs:4,social:true},{npcs:10},{npcs:10,social:true},{npcs:25},{npcs:25,social:true},{npcs:25,studentJobs:true},{npcs:25,studentJobs:true,social:true},{npcs:50,studentJobs:true},{npcs:50,studentJobs:true,social:true},{npcs:100,studentJobs:true},{npcs:100,studentJobs:true,social:true}]){
  console.log('BENCHMARK '+JSON.stringify(benchmarkIntegrated({...fixture,minutes,repeats:o.repeats})));
 }
 console.log('BENCHMARK '+JSON.stringify(benchmarkIndependent({count:o.independent,minutes,repeats:o.repeats})));
}

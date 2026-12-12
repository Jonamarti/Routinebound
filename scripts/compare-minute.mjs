// Paired, same-runner performance comparison. No timing assertion.
// Alternate fresh-process order; require the full result fingerprints.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cpus} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const script=fileURLToPath(import.meta.url),head=fileURLToPath(new URL('../',import.meta.url));
export const pairedScenarios=Object.freeze(['solo','independent:32','25:jobs','25:jobs:social','50:jobs','50:jobs:social','100:jobs','100:jobs:social']);
const round=n=>Math.round(n*1000)/1000;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const validTime=n=>Number.isFinite(n)&&n>0;
const validationMs=r=>r.validation?.medianMs;
function metrics(base,next){
 assert.match(base.fingerprint,/^[a-f0-9]{64}$/);
 assert.equal(next.fingerprint,base.fingerprint,'Result fingerprint differs');
 assert.equal(next.saveBytes,base.saveBytes,'Save size differs');
 assert.equal(next.actors,base.actors);
 assert.equal(next.minutes,base.minutes);
 assert(validTime(base.advanceMs)&&validTime(next.advanceMs),'Invalid advance timing');
 const a=validationMs(base),b=validationMs(next);
 assert.equal(a===undefined,b===undefined);
 assert(a===undefined||(Number.isFinite(a)&&a>=0&&Number.isFinite(b)&&b>=0),'Invalid validation timing');
 return {advanceBaseMs:base.advanceMs,advanceHeadMs:next.advanceMs,advanceRatio:next.advanceMs/base.advanceMs,
  ...(a===undefined?{}:{validationBaseMs:a,validationHeadMs:b,...(a>0?{validationRatio:b/a}:{})})};
}
export function summarizePairs(pairs){
 assert(pairs.length>0);
 const first=pairs[0].base;
 const samples=pairs.map(({base,head,order})=>{
  assert(['base-head','head-base'].includes(order));
  assert.equal(base.fingerprint,first.fingerprint,'Baseline changed across pairs');
  assert.equal(base.saveBytes,first.saveBytes);
  return {...metrics(base,head),order};
 });
 const pick=k=>samples.map(x=>x[k]);
 const ratios=pick('advanceRatio'),v=pick('validationRatio').filter(x=>x!==undefined);
 return {pairs:pairs.length,actors:first.actors,minutes:first.minutes,fingerprint:first.fingerprint,saveBytes:first.saveBytes,
  advanceBaseMedianMs:round(median(pick('advanceBaseMs'))),advanceHeadMedianMs:round(median(pick('advanceHeadMs'))),
  advanceRatioMedian:round(median(ratios)),advanceRatioRange:[round(Math.min(...ratios)),round(Math.max(...ratios))],
  ...(v.length===pairs.length?{validationRatioMedian:round(median(v))}:{}),
  samples:samples.map(s=>Object.fromEntries(Object.entries(s).map(([k,x])=>[k,typeof x==='number'?round(x):x])))};
}
async function worker(root,scenario,minutes){
 assert(pairedScenarios.includes(scenario));
 const b=await import(pathToFileURL(resolve(root,'scripts/benchmark-minute.mjs')).href);
 if(scenario==='independent:32')return b.benchmarkIndependent({count:32,minutes,repeats:3});
 const solo=scenario==='solo',npcs=solo?0:Number(scenario.split(':')[0]);
 return b.benchmarkIntegrated({npcs,studentJobs:!solo,social:scenario.endsWith(':social'),minutes,repeats:3,componentIterations:20});
}
function child(root,scenario,minutes){
 const r=spawnSync(process.execPath,[script,'--worker',root,scenario,String(minutes)],{encoding:'utf8',timeout:120_000,maxBuffer:2*1024*1024});
 if(r.error)throw r.error;
 assert.equal(r.status,0,r.stderr||r.stdout);
 return JSON.parse(r.stdout);
}
export function compareScenario({base,head:target=head,scenario,pairs=5,minutes=1440}){
 assert.equal(typeof base,'string');assert(base.length>0);
 assert(pairedScenarios.includes(scenario));
 assert(Number.isSafeInteger(pairs)&&pairs>=1&&pairs<=9);
 assert(Number.isSafeInteger(minutes)&&minutes>=60&&minutes<=10080);
 const results=[];
 for(let i=0;i<pairs;i++){
  const order=i%2===0?'base-head':'head-base';
  let a,b;
  if(order==='base-head'){a=child(base,scenario,minutes);b=child(target,scenario,minutes);}
  else{b=child(target,scenario,minutes);a=child(base,scenario,minutes);}
  metrics(a,b);results.push({base:a,head:b,order});
 }
 return summarizePairs(results);
}
function options(argv){
 const o={pairs:5,minutes:1440,scenarios:pairedScenarios},seen=new Set();
 for(const a of argv){
  const m=/^--(base|pairs|minutes|scenarios)=(.+)$/.exec(a);
  assert(m,'Invalid paired benchmark argument: '+a);
  const [,k,v]=m;assert(!seen.has(k),'Duplicate argument: '+k);seen.add(k);
  if(k==='base')o.base=resolve(v);
  else if(k==='scenarios'){o.scenarios=v.split(',');assert(o.scenarios.every(s=>pairedScenarios.includes(s))&&new Set(o.scenarios).size===o.scenarios.length);}
  else{assert(/^\d+$/.test(v));o[k]=Number(v);}
 }
 assert(o.base,'Usage: compare-minute.mjs --base=/path/to/baseline [--pairs=1..9] [--minutes=60..10080] [--scenarios=solo,...]');
 assert(Number.isSafeInteger(o.pairs)&&o.pairs>=1&&o.pairs<=9);
 assert(Number.isSafeInteger(o.minutes)&&o.minutes>=60&&o.minutes<=10080);
 return o;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const argv=process.argv.slice(2);
 if(argv[0]==='--worker'){
  assert.equal(argv.length,4);
  console.log(JSON.stringify(await worker(argv[1],argv[2],Number(argv[3]))));
 }else{
  const o=options(argv);
  console.log('PAIRED_ENV '+JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,cpuModel:cpus()[0]?.model,pairs:o.pairs,minutes:o.minutes,scenarios:o.scenarios,method:'alternating fresh processes; equal warmup and three timed repeats; ratio head/base'}));
  for(const scenario of o.scenarios)console.log('PAIRED_BENCHMARK '+JSON.stringify({scenario,...compareScenario({...o,scenario})}));
 }
}

// Isolated-process memory/phase benchmark; never changes gameplay or save format.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {Session} from 'node:inspector';
import {performance} from 'node:perf_hooks';
import {cpus} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const script=fileURLToPath(import.meta.url);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const round=n=>Math.round(n*1000)/1000;
const median=values=>{const a=[...values].sort((x,y)=>x-y),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const integer=(s,min,max)=>{assert.match(String(s),/^\d+$/);const n=Number(s);assert(Number.isSafeInteger(n)&&n>=min&&n<=max,'Invalid benchmark limit');return n;};
const integrated=['integrated:0','integrated:2','integrated:4','integrated:4:social','integrated:10','integrated:10:social','integrated:25','integrated:25:social','integrated:25:jobs','integrated:25:jobs:social','integrated:50:jobs','integrated:50:jobs:social','integrated:100:jobs','integrated:100:jobs:social'];
function fixtureSpec(id){
 if(integrated.includes(id))return {kind:'integrated',npcs:Number(id.split(':')[1]),social:id.endsWith(':social'),...(id.includes(':jobs')?{studentJobs:true}:{})};
 const m=/^independent:(\d+)$/.exec(id);
 assert(m,'Invalid scenario: '+id);
 return {kind:'independent',count:integer(m[1],1,256)};
}
function snapshot(){
 assert.equal(typeof globalThis.gc,'function','Worker must run with --expose-gc');
 globalThis.gc();
 return {...process.memoryUsage(),maxRssKiB:process.resourceUsage().maxRSS};
}
function phase(name,fn,phases){
 const before=snapshot(),start=performance.now(),cpu=process.cpuUsage();
 const value=fn();
 const elapsedMs=performance.now()-start,usedCpu=process.cpuUsage(cpu);
 const after=snapshot();
 phases.push({name,elapsedMs:round(elapsedMs),cpuUserUs:usedCpu.user,cpuSystemUs:usedCpu.system,before,after});
 return value;
}
// Leaf samples, grouped by source module, are a sampled CPU attribution,
// not an exclusive wall-time breakdown of application phases.
async function cpuSample(fn){
 const s=new Session();s.connect();
 const post=(method,params={})=>new Promise((resolve,reject)=>s.post(method,params,(err,value)=>err?reject(err):resolve(value)));
 try{
  await post('Profiler.enable');await post('Profiler.setSamplingInterval',{interval:1000});await post('Profiler.start');
  const value=fn();
  const {profile}=await post('Profiler.stop');
  const frames=new Map(profile.nodes.map(n=>[n.id,n.callFrame]));
  const totals=new Map();
  for(let i=0;i<(profile.samples??[]).length;i++){
   const frame=frames.get(profile.samples[i]);
   const url=frame?.url??'';
   const repoRoot=new URL('../',import.meta.url).href;
   const name=url.startsWith(repoRoot)?url.slice(repoRoot.length):url||frame?.functionName||'(unknown)';
   const entry=totals.get(name)??{source:name,samples:0,sampledUs:0};
   entry.samples++;entry.sampledUs+=profile.timeDeltas?.[i]??0;totals.set(name,entry);
  }
  return {value,profile:{sampleCount:profile.samples?.length??0,durationUs:profile.endTime-profile.startTime,modules:[...totals.values()].sort((a,b)=>b.sampledUs-a.sampledUs||a.source.localeCompare(b.source))}};
 }finally{s.disconnect();}
}
async function worker(id,minutes,wantCpu){
 const spec=fixtureSpec(id),baseline=snapshot(),phases=[];
 // Dynamic imports keep the pre-engine checkpoint separate.
 const importStart=performance.now();
 const bench=await import('./benchmark-minute.mjs');
 const engine=await import('../web/application/minute-engine.mjs');
 const importMs=round(performance.now()-importStart),afterImport=snapshot();
 const make=()=>spec.kind==='integrated'?[bench.benchmarkWorld(spec)]:bench.independentActorFixture(spec.count);
 const advance=states=>states.map(s=>bench.benchmarkAdvance(s,minutes));
 let states=phase('fixture',make,phases);
 const initialHash=digest(states);
 let results=phase('advance',()=>advance(states),phases);
 const fingerprint=digest(spec.kind==='integrated'?results[0]:results);
 assert.equal(digest(states),initialHash,'Input changed');
 let finalStates=results.map(r=>r.state);
 phase('validation',()=>{for(const s of finalStates)engine.validateMinuteGame(s);},phases);
 let cloned=phase('clone',()=>structuredClone(finalStates),phases);
 assert.deepEqual(cloned,finalStates);cloned=null;
 let raw=phase('serialization',()=>finalStates.map(s=>JSON.stringify(s)),phases);
 const stateJsonBytes=raw.reduce((n,s)=>n+Buffer.byteLength(s),0);
 let loaded=phase('load',()=>raw.map(s=>engine.loadMinuteGame(s)),phases);
 assert.deepEqual(loaded,finalStates);
 loaded=null;raw=null;cloned=null;finalStates=null;results=null;states=null;
 const afterRelease=snapshot();
 // CPU sampling is a separate repeat, never included in memory/timing phases.
 let cpu=null;
 if(wantCpu){
  const fresh=make();
  const sampled=await cpuSample(()=>advance(fresh));
  assert.equal(digest(spec.kind==='integrated'?sampled.value[0]:sampled.value),fingerprint,'CPU repeat differs');
  cpu=sampled.profile;
 }
 return {id,spec,minutes,actors:spec.kind==='integrated'?spec.npcs+1:spec.count,fingerprint,stateJsonBytes,baseline,importMs,afterImport,phases,afterRelease,cpu};
}
function child(id,minutes,cpu){
 const args=['--expose-gc',script,'--worker='+id,'--minutes='+minutes];
 if(cpu)args.push('--cpu');
 const r=spawnSync(process.execPath,args,{encoding:'utf8',timeout:120_000,maxBuffer:4*1024*1024});
 if(r.error)throw r.error;
 assert.equal(r.status,0,r.stderr||r.stdout);
 return JSON.parse(r.stdout);
}
function options(argv){
 const o={days:1,repeats:3,counts:[16,32,64,128],cpu:false};
 for(const a of argv){
  if(a==='--cpu'){o.cpu=true;continue;}
  const m=/^--(days|repeats|independent)=(.+)$/.exec(a);
  assert(m,'Usage: profile-minute.mjs [--days=1..7] [--repeats=1..5] [--independent=16,32,64,128] [--cpu]');
  if(m[1]==='independent'){
   o.counts=m[2].split(',').map(s=>integer(s,1,256));
   assert(o.counts.length<=8&&new Set(o.counts).size===o.counts.length,'Invalid independent counts');
  }else o[m[1]]=integer(m[2],1,m[1]==='days'?7:5);
 }
 return o;
}
function summary(runs){
 const first=runs[0];
 for(const r of runs)assert.equal(r.fingerprint,first.fingerprint,'Scenario fingerprint changed');
 const med=fn=>round(median(runs.map(fn)));
 return {id:first.id,actors:first.actors,minutes:first.minutes,repeats:runs.length,fingerprint:first.fingerprint,stateJsonBytes:first.stateJsonBytes,
  baselineRssBytes:med(r=>r.baseline.rss),afterImportRssBytes:med(r=>r.afterImport.rss),
  fixtureHeapDeltaBytes:med(r=>r.phases[0].after.heapUsed-r.afterImport.heapUsed),
  fixtureRssDeltaBytes:med(r=>r.phases[0].after.rss-r.afterImport.rss),
  peakRssKiB:med(r=>r.afterRelease.maxRssKiB),
  maxObservedRssKiB:Math.max(...runs.map(r=>r.afterRelease.maxRssKiB)),
  phases:first.phases.map((p,i)=>({name:p.name,medianMs:med(r=>r.phases[i].elapsedMs),minMs:Math.min(...runs.map(r=>r.phases[i].elapsedMs)),maxMs:Math.max(...runs.map(r=>r.phases[i].elapsedMs)),heapDeltaBytes:med(r=>r.phases[i].after.heapUsed-r.phases[i].before.heapUsed)}))};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const argv=process.argv.slice(2);
 if(argv[0]?.startsWith('--worker=')){
  assert(argv.length===2||argv.length===3&&argv[2]==='--cpu','Invalid worker arguments');
  assert(argv[1]?.startsWith('--minutes='),'Missing minutes');
  console.log(JSON.stringify(await worker(argv[0].slice(9),integer(argv[1].slice(10),1,10080),argv.includes('--cpu'))));
 }else{
  const o=options(argv);
  console.log('PROFILE_ENV '+JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,cpuModel:cpus()[0]?.model,days:o.days,repeats:o.repeats,independent:o.counts,cpu:o.cpu,units:{memory:'bytes except maxRssKiB',peak:'process lifetime high water mark before separate CPU sample',timings:'cold process phases, forced GC outside timing'}}));
  for(const id of [...integrated,...o.counts.map(n=>'independent:'+n)]){
   const runs=[];
   for(let i=0;i<o.repeats;i++){
    const r=child(id,o.days*1440,o.cpu&&i===0);runs.push(r);
    console.log('PROFILE_RUN '+JSON.stringify(r));
   }
   console.log('PROFILE_SUMMARY '+JSON.stringify(summary(runs)));
  }
 }
}

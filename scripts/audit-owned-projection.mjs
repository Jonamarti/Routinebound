// #152: measure actual owned-player commands including canonical response
// materialization/validation. Separate from Scale C NPC-only timings.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync,execFileSync} from 'node:child_process';
import {cpus,totalmem} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {benchmarkWorld} from './benchmark-minute.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';

const sizes=[4,10,100,250,500,1000],script=fileURLToPath(import.meta.url);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ms=x=>Math.round(x*1000)/1000;
const percentile=(xs,p)=>[...xs].sort((a,b)=>a-b)[Math.max(0,Math.ceil(xs.length*p)-1)];
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const print=(tag,value)=>console.log(tag+' '+JSON.stringify(value));
function sha(){try{return execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();}catch{return process.env.GITHUB_SHA??'unknown';}}
export function measureOwnedProjectionCase({npcs=100,minutes=1440,reuseOwnedProjection=true,batchOwnedProjection=false,profileOwned=false,leanOwnedProjection=false}={}){
 assert(sizes.includes(npcs)&&Number.isSafeInteger(minutes)&&minutes>0&&minutes<=10080&&typeof reuseOwnedProjection==='boolean'&&typeof batchOwnedProjection==='boolean'&&typeof profileOwned==='boolean'&&typeof leanOwnedProjection==='boolean');
 global.gc?.();
 const start=performance.now(),world=benchmarkWorld({npcs,social:true,studentJobs:npcs>=50}),fixtureMs=performance.now()-start;
 const options={deferQuietSleep:true,reuseDetailedDrafts:true,reuseOwnedProjection,batchOwnedProjection,profileOwned,leanOwnedProjection};
 const init=performance.now(),lab=createHybridPlayerTransactionLab(world,options);
 const ids=activePopulationIds(world.population);
 lab.applyDetailPlan({minute:world.timeline.minute,lod0:['p'],lod1:ids.slice(0,1),lod2:[],lod3:ids.slice(1),lod4:[]});
 const initializationMs=performance.now()-init,trace=createHash('sha256'),latencies=[],projection={materialized:0,reused:0,skippedScans:0,localCandidates:0,consolidatedChecks:0};
 const phaseMs={};
 let state=world,commandCpuMs=0,commandWallMs=0,peakSampledHeapBytes=process.memoryUsage().heapUsed,actorMinutes=0,offers=0,completed=0;
 function execute(command){
  const cpu=process.cpuUsage(),t=performance.now(),r=lab.execute(command),wall=performance.now()-t,used=process.cpuUsage(cpu);
  assert(r.ok,r.code+': '+r.error);
  commandWallMs+=wall;commandCpuMs+=(used.user+used.system)/1000;latencies.push(wall);
  state=r.state;
  if(r.ownedProfile){
   for(const [k,n] of Object.entries({...r.ownedProfile.phases,unattributed:r.ownedProfile.unattributedMs}))phaseMs[k]=(phaseMs[k]??0)+n;
  }
  const p=r.populationAdvance;
  if(r.elapsed){
   assert.equal(Object.keys(p.reports).length,npcs);
   for(const report of Object.values(p.reports))assert.equal(report.elapsed,r.elapsed);
   actorMinutes+=r.elapsed*npcs;
  }
  for(const [k,n] of Object.entries(p?.metrics?.ownedProjection??{}))projection[k]+=n;
  completed+=(p?.completed??[]).length;
  // Exclude timings and diagnostic work counters, but include exact state,
  // receipt order, activities, contact facts and compact conservation.
  trace.update(JSON.stringify({command,state,code:r.code,elapsed:r.elapsed,paid:r.paid,receipts:r.receipts,activityMinutes:r.activityMinutes,
   secondaryMinutes:r.secondaryMinutes,encounterCompleted:r.encounterCompleted,population:p&&{reports:p.reports,detailedReports:p.detailedReports,started:p.started,completed:p.completed,promotions:p.promotions}}));
  peakSampledHeapBytes=Math.max(peakSampledHeapBytes,process.memoryUsage().heapUsed);
  return r;
 }
 execute({type:'initiative.configure',enabled:true,duringActivities:true});
 const end=world.timeline.minute+minutes;
 while(state.timeline.minute<end){
  if(state.initiative?.pending){offers++;execute({type:'initiative.respond',accept:offers%2===1});continue;}
  const remaining=end-state.timeline.minute,step=Math.min(15-state.timeline.minute%15,remaining);
  const r=execute({type:'routine.advance',minutes:step});
  assert(r.elapsed>0||r.code==='INVITATION_PENDING','unexpected blocked integrated fixture: '+r.code);
 }
 assert.equal(actorMinutes,npcs*minutes);
 const saveStart=performance.now(),raw=lab.saveCanonical(),saveMs=performance.now()-saveStart;
 const loadStart=performance.now(),restored=loadHybridPlayerTransactionLab(raw,options),loadMs=performance.now()-loadStart;
 assert.deepEqual(restored.snapshot(),state);
 assert.equal(restored.saveCanonical(),raw);
 return {npcs,minutes,reuseOwnedProjection,batchOwnedProjection,profileOwned,leanOwnedProjection,commands:latencies.length,actorMinutes,offers,completed,projection,
  phaseMs:Object.fromEntries(Object.entries(phaseMs).map(([k,v])=>[k,ms(v)])),
  fixtureMs:ms(fixtureMs),initializationMs:ms(initializationMs),commandWallMs:ms(commandWallMs),commandCpuMs:ms(commandCpuMs),
  commandP95Ms:ms(percentile(latencies,.95)),commandMaxMs:ms(Math.max(...latencies)),peakRssKiB:process.resourceUsage().maxRSS,
  peakSampledHeapBytes,saveBytes:Buffer.byteLength(raw),saveMs:ms(saveMs),loadMs:ms(loadMs),
  fingerprint:trace.digest('hex'),finalFingerprint:digest(state)};
}
function main(args){
 if(args[0]==='--worker'){
  assert(args.length===4||args.length===5);const kind=args[4]??'projection';assert(['projection','batch','lean'].includes(kind));
  console.log(JSON.stringify(measureOwnedProjectionCase({npcs:Number(args[1]),minutes:Number(args[2]),
   reuseOwnedProjection:kind!=='projection'||args[3]==='reuse',batchOwnedProjection:kind==='batch'&&args[3]==='reuse',profileOwned:kind!=='projection',leanOwnedProjection:kind==='lean'&&args[3]==='reuse'})));return;
 }
 const opts={npcs:'all',minutes:'1440',repeats:'3',kind:'projection'},seen=new Set();
 for(const a of args){const m=/^--(npcs|minutes|repeats|kind)=(.+)$/.exec(a);assert(m&&!seen.has(m[1]),'Invalid audit argument '+a);seen.add(m[1]);opts[m[1]]=m[2];}
 assert(['projection','batch','lean'].includes(opts.kind));
 const selected=opts.npcs==='all'?[100,250,500,1000]:[Number(opts.npcs)],minutes=Number(opts.minutes),repeats=Number(opts.repeats);
 assert(selected.every(n=>sizes.includes(n))&&Number.isSafeInteger(minutes)&&minutes>0&&minutes<=10080&&Number.isSafeInteger(repeats)&&repeats>=3&&repeats<=9);
 print('OWNED_ENV',{sha:sha(),node:process.version,platform:process.platform,arch:process.arch,cpuModel:cpus()[0]?.model,logicalCpus:cpus().length,totalMemoryBytes:totalmem(),minutes,repeats,kind:opts.kind,scope:'actual owned-player commands with initiative, materialized response, save and reentry; Node not browser'});
 for(const npcs of selected){
  const samples={baseline:[],reuse:[]};
  for(let rep=0;rep<repeats;rep++){
   for(const mode of rep%2?['reuse','baseline']:['baseline','reuse']){
    const child=spawnSync(process.execPath,['--expose-gc',script,'--worker',String(npcs),String(minutes),mode,opts.kind],{encoding:'utf8',timeout:20*60*1000,maxBuffer:2*1024*1024});
    if(child.error)throw child.error;assert.equal(child.status,0,child.stderr||child.stdout);
    const r=JSON.parse(child.stdout),first=samples.baseline[0]??samples.reuse[0];
    if(first){
     for(const k of ['fingerprint','finalFingerprint','actorMinutes','offers','completed','commands','saveBytes'])assert.equal(r[k],first[k],k+' differs');
    }
    if(samples[mode].length)assert.deepEqual(r.projection,samples[mode][0].projection);
    samples[mode].push(r);print('OWNED_SAMPLE',{rep:rep+1,mode,...r});
   }
  }
  const summary=Object.fromEntries(Object.entries(samples).map(([mode,rs])=>[mode,{
   commandWallMs:median(rs.map(r=>r.commandWallMs)),commandCpuMs:median(rs.map(r=>r.commandCpuMs)),
   commandP95Ms:median(rs.map(r=>r.commandP95Ms)),commandMaxMs:Math.max(...rs.map(r=>r.commandMaxMs)),
   peakRssKiB:Math.max(...rs.map(r=>r.peakRssKiB)),peakSampledHeapBytes:Math.max(...rs.map(r=>r.peakSampledHeapBytes)),
   phaseMs:Object.fromEntries([...new Set(rs.flatMap(r=>Object.keys(r.phaseMs)))].sort().map(k=>[k,median(rs.map(r=>r.phaseMs[k]??0))])),
   saveMs:median(rs.map(r=>r.saveMs)),loadMs:median(rs.map(r=>r.loadMs)),saveBytes:rs[0].saveBytes,projection:rs[0].projection,
   actorMinutes:rs[0].actorMinutes,offers:rs[0].offers,completed:rs[0].completed,fingerprint:rs[0].fingerprint
  }]));
  print('OWNED_CASE',{npcs,minutes,repeats,kind:opts.kind,...summary,pairedWallRatio:median(samples.reuse.map((r,j)=>r.commandWallMs/samples.baseline[j].commandWallMs)),materializationRatio:summary.reuse.projection.materialized/summary.baseline.projection.materialized});
 }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main(process.argv.slice(2));

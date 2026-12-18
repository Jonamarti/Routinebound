// #152 I3e. Compare actual player-facing command + observation with
// the full-response owner. An independent full checkpoint is deliberately
// outside BOTH command timers; its cost is reported, not hidden.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync,execFileSync} from 'node:child_process';
import {cpus,totalmem} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {benchmarkWorld} from './benchmark-minute.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcSocialHistories} from '../web/domain/npc-social-state.mjs';

const sizes=[4,10,100,250,500,1000],script=fileURLToPath(import.meta.url);
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ms=x=>Math.round(x*1000)/1000;
const percentile=(xs,p)=>[...xs].sort((a,b)=>a-b)[Math.max(0,Math.ceil(xs.length*p)-1)];
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const print=(tag,value)=>console.log(tag+' '+JSON.stringify(value));
function sha(){try{return execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();}catch{return process.env.GITHUB_SHA??'unknown';}}
function visibleReport({state,populationAdvance,npcReports,npcEncountersCompleted,promotions,observation,ownedProfile,...rest}){return rest;}
function canonicalObservation(s){
 const {population,npcSocial,relationships,encounters,...player}=s;
 return {kind:'hybrid-observation-v1',minute:s.timeline.minute,player,encounters:encounters??{active:null,history:{}},contacts:localNpcContacts(s)};
}
export function measureOwnedObservationCase({npcs=100,minutes=1440,observed=true,cacheOwnedValidation=false}={}){
 assert(sizes.includes(npcs)&&Number.isSafeInteger(minutes)&&minutes>0&&minutes<=10080&&typeof observed==='boolean'&&typeof cacheOwnedValidation==='boolean'&&(!cacheOwnedValidation||observed));
 global.gc?.();
 const t0=performance.now(),world=benchmarkWorld({npcs,social:true,studentJobs:npcs>=50}),fixtureMs=performance.now()-t0;
 const options={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,profileOwned:true,cacheOwnedValidation};
 const start=performance.now(),lab=createHybridPlayerTransactionLab(world,options),ids=activePopulationIds(world.population);
 lab.applyDetailPlan({minute:world.timeline.minute,lod0:['p'],lod1:ids.slice(0,1),lod2:[],lod3:ids.slice(1),lod4:[]});
 const initializationMs=performance.now()-start,trace=createHash('sha256'),latencies=[],phaseMs={};
 let state=world,commandCpuMs=0,commandWallMs=0,auditSnapshotMs=0,actorMinutes=0,offers=0,peakSampledHeapBytes=process.memoryUsage().heapUsed;
 function execute(command){
  const cpu=process.cpuUsage(),t=performance.now();
  const r=observed?lab.executeObserved(command):lab.execute(command),observation=observed?r.observation:lab.observe();
  const wall=performance.now()-t,used=process.cpuUsage(cpu);
  assert(r.ok,r.code+': '+r.error);commandWallMs+=wall;commandCpuMs+=(used.user+used.system)/1000;latencies.push(wall);
  for(const [k,n] of Object.entries({...r.ownedProfile.phases,unattributed:r.ownedProfile.unattributedMs}))phaseMs[k]=(phaseMs[k]??0)+n;
  if(r.elapsed){
   if(!observed){
    assert.equal(Object.keys(r.populationAdvance.reports).length,npcs);
    for(const p of Object.values(r.populationAdvance.reports))assert.equal(p.elapsed,r.elapsed);
   }
   actorMinutes+=r.elapsed*npcs;
  }
  const audit=performance.now();state=lab.snapshot();auditSnapshotMs+=performance.now()-audit;
  if(!observed)assert.deepEqual(r.state,state);
  assert.deepEqual(observation,canonicalObservation(state));
  trace.update(JSON.stringify({command,state,observation,report:visibleReport(r)}));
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
 assert.deepEqual(restored.snapshot(),state);assert.equal(restored.saveCanonical(),raw);
 return {npcs,minutes,observed,cacheOwnedValidation,commands:latencies.length,actorMinutes,offers,completed:npcSocialHistories(state.npcSocial).reduce((n,h)=>n+h.sessions,0),
  phaseMs:Object.fromEntries(Object.entries(phaseMs).map(([k,v])=>[k,ms(v)])),fixtureMs:ms(fixtureMs),initializationMs:ms(initializationMs),
  commandWallMs:ms(commandWallMs),commandCpuMs:ms(commandCpuMs),auditSnapshotMs:ms(auditSnapshotMs),
  commandP95Ms:ms(percentile(latencies,.95)),commandMaxMs:ms(Math.max(...latencies)),peakRssKiB:process.resourceUsage().maxRSS,
  peakSampledHeapBytes,saveBytes:Buffer.byteLength(raw),saveMs:ms(saveMs),loadMs:ms(loadMs),fingerprint:trace.digest('hex'),finalFingerprint:digest(state)};
}
function main(args){
 if(args[0]==='--worker'){
  assert.equal(args.length,4);assert(['full','observed','cached'].includes(args[3]));
  console.log(JSON.stringify(measureOwnedObservationCase({npcs:Number(args[1]),minutes:Number(args[2]),observed:args[3]!=='full',cacheOwnedValidation:args[3]==='cached'})));return;
 }
 const opts={npcs:'all',minutes:'1440',repeats:'3',comparison:'observation'},seen=new Set();
 for(const a of args){const m=/^--(npcs|minutes|repeats|comparison)=(.+)$/.exec(a);assert(m&&!seen.has(m[1]),'Invalid audit argument '+a);seen.add(m[1]);opts[m[1]]=m[2];}
 const selected=opts.npcs==='all'?[100,500,1000]:[Number(opts.npcs)],minutes=Number(opts.minutes),repeats=Number(opts.repeats);
 assert(selected.every(n=>sizes.includes(n))&&Number.isSafeInteger(minutes)&&minutes>0&&minutes<=10080&&Number.isSafeInteger(repeats)&&repeats>=3&&repeats<=9);
 assert(['observation','validation'].includes(opts.comparison));
 const cache=opts.comparison==='validation',control=cache?'observed':'full',candidate=cache?'cached':'observed';
 const tag=cache?'OWNED_VALIDATION':'OWNED_OBSERVATION';
 print(tag+'_ENV',{sha:sha(),node:process.version,platform:process.platform,arch:process.arch,cpuModel:cpus()[0]?.model,logicalCpus:cpus().length,totalMemoryBytes:totalmem(),minutes,repeats,scope:(cache?'executeObserved without vs with immutable static validation cache':'full response + observe vs executeObserved')+'; independent full checkpoint timed separately in both; Node, not browser'});
 for(const npcs of selected){
  const samples={[control]:[],[candidate]:[]};
  for(let rep=0;rep<repeats;rep++){
   for(const mode of rep%2?[candidate,control]:[control,candidate]){
    const child=spawnSync(process.execPath,['--expose-gc',script,'--worker',String(npcs),String(minutes),mode],{encoding:'utf8',timeout:20*60*1000,maxBuffer:2*1024*1024});
    if(child.error)throw child.error;assert.equal(child.status,0,child.stderr||child.stdout);
    const r=JSON.parse(child.stdout),first=samples[control][0]??samples[candidate][0];
    if(first)for(const k of ['fingerprint','finalFingerprint','actorMinutes','offers','completed','commands','saveBytes'])assert.equal(r[k],first[k],k+' differs');
    samples[mode].push(r);print(tag+'_SAMPLE',{rep:rep+1,mode,...r});
   }
  }
  const summary=Object.fromEntries(Object.entries(samples).map(([mode,rs])=>[mode,{
   commandWallMs:median(rs.map(r=>r.commandWallMs)),commandCpuMs:median(rs.map(r=>r.commandCpuMs)),
   auditSnapshotMs:median(rs.map(r=>r.auditSnapshotMs)),commandP95Ms:median(rs.map(r=>r.commandP95Ms)),commandMaxMs:Math.max(...rs.map(r=>r.commandMaxMs)),
   peakRssKiB:Math.max(...rs.map(r=>r.peakRssKiB)),peakSampledHeapBytes:Math.max(...rs.map(r=>r.peakSampledHeapBytes)),
   phaseMs:Object.fromEntries([...new Set(rs.flatMap(r=>Object.keys(r.phaseMs)))].sort().map(k=>[k,median(rs.map(r=>r.phaseMs[k]??0))])),
   saveMs:median(rs.map(r=>r.saveMs)),loadMs:median(rs.map(r=>r.loadMs)),saveBytes:rs[0].saveBytes,
   actorMinutes:rs[0].actorMinutes,offers:rs[0].offers,completed:rs[0].completed,fingerprint:rs[0].fingerprint
  }]));
  print(tag+'_CASE',{npcs,minutes,repeats,...summary,pairedWallRatio:median(samples[candidate].map((r,j)=>r.commandWallMs/samples[control][j].commandWallMs))});
 }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main(process.argv.slice(2));

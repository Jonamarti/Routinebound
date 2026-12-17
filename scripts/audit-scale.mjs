// #151: fixed-fixture scalability audit; deliberately separate from fast CI.
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {cpus,totalmem} from 'node:os';
import {fileURLToPath} from 'node:url';
import {measureIndexedScaleCase,verifyIndexedSocialReplay} from './compare-indexed-social.mjs';

const script=fileURLToPath(import.meta.url);
const sizes=[100,250,500,1000],modes=['detailed','mixed','deferred'];
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
const print=(tag,value)=>console.log(tag+' '+JSON.stringify(value));
function sha(){
 try{return execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();}catch{return process.env.GITHUB_SHA??'unknown';}
}
function worker(npcs,days,mode){
 const r=spawnSync(process.execPath,['--expose-gc',script,'--worker',String(npcs),String(days),mode],{
  encoding:'utf8',timeout:20*60*1000,maxBuffer:2*1024*1024});
 if(r.error)throw r.error;
 assert.equal(r.status,0,r.stderr||r.stdout);
 return JSON.parse(r.stdout);
}
function invariant(r){
 const {fingerprint,learningFingerprint,fixtureFingerprint,metrics,spatial,diagnosticStateBytes,commonProjectionBytes}=r;
 return {fingerprint,learningFingerprint,fixtureFingerprint,metrics,spatial,diagnosticStateBytes,commonProjectionBytes};
}
const args=process.argv.slice(2);
if(args[0]==='--worker'){
 assert.equal(args.length,4);printWorker();
}else{
 const options={kind:'performance',npcs:'all',repeats:3},seen=new Set();
 for(const a of args){
  const m=/^--(kind|npcs|repeats)=(.+)$/.exec(a);
  assert(m,'Invalid scale audit argument '+a);assert(!seen.has(m[1]));seen.add(m[1]);options[m[1]]=m[2];
 }
 assert(['performance','oracle'].includes(options.kind));
 const selected=options.npcs==='all'?sizes:[Number(options.npcs)];
 assert(selected.every(n=>sizes.includes(n)));
 const repeats=Number(options.repeats);
 assert(Number.isSafeInteger(repeats)&&repeats>=3&&repeats<=9);
 print('SCALE_ENV',{sha:sha(),node:process.version,platform:process.platform,arch:process.arch,cpuModel:cpus()[0]?.model,
  logicalCpus:cpus().length,totalMemoryBytes:totalmem(),fixture:'scale-v1 deterministic catalogue; legacy identity seed 2030',
  scope:'indexed NPC-only lab with independent Alex observer; not integrated player/UI or hybrid save format',...options,repeats});
 for(const npcs of selected){
  if(options.kind==='oracle'){
   const r=verifyIndexedSocialReplay({npcs,days:7,deferQuietSleep:true,reuseDetailedDrafts:true,auditScale:true});
   print('SCALE_ORACLE',r);
   // Report breaches without mistaking descriptive sampled capacity for
   // enforced admission. The issue's acceptance remains a manual decision.
   if(!r.scaleAudit.occupancy.withinSampledLimits)print('SCALE_OCCUPANCY_REVIEW',{npcs,overLimit:r.scaleAudit.occupancy.overLimit});
   continue;
  }
  for(const days of [1,7]){
   const samples=Object.fromEntries(modes.map(m=>[m,[]]));
   for(let i=0;i<repeats;i++){
    // Reverse the order on alternate repetitions to reduce runner drift.
    for(const mode of (i%2===0?modes:[...modes].reverse())){
     const r=worker(npcs,days,mode);
     assert.equal(r.npcs,npcs);assert.equal(r.days,days);assert.equal(r.mode,mode);assert(r.gcAvailable);
     if(samples[mode].length)assert.deepEqual(invariant(r),invariant(samples[mode][0]),'Same-mode replay differs');
     samples[mode].push(r);
     print('SCALE_SAMPLE',{rep:i+1,...r});
    }
   }
   for(const mode of modes){
    const rs=samples[mode],first=rs[0],detailed=samples.detailed[0];
    assert.equal(first.fingerprint,detailed.fingerprint,'Cross-mode common causal trace differs');
    assert.equal(first.fixtureFingerprint,detailed.fixtureFingerprint);
    for(const key of ['actorMinutes','started','completed','observedContacts'])assert.equal(first.metrics[key],detailed.metrics[key],key+' differs');
    const coreWallMs=median(rs.map(r=>r.coreWallMs)),peakRssKiB=Math.max(...rs.map(r=>r.peakRssKiB));
    print('SCALE_CASE',{npcs,days,mode,repeats,coreWallMs,coreWallRangeMs:[Math.min(...rs.map(r=>r.coreWallMs)),Math.max(...rs.map(r=>r.coreWallMs))],
     coreCpuMs:median(rs.map(r=>r.coreCpuMs)),peakRssKiB,peakSampledHeapBytes:Math.max(...rs.map(r=>r.peakSampledHeapBytes)),
     boundaryP95MedianMs:median(rs.map(r=>r.boundaryMs.p95)),boundaryMaxMs:Math.max(...rs.map(r=>r.boundaryMs.max)),
     fixtureMs:median(rs.map(r=>r.fixtureMs)),initializationMs:median(rs.map(r=>r.initializationMs)),
     materializeMs:median(rs.map(r=>r.materializeMs)),diagnosticSerializeMs:median(rs.map(r=>r.diagnosticSerializeMs)),
     diagnosticStateBytes:first.diagnosticStateBytes,actorMinutes:first.metrics.actorMinutes,completed:first.metrics.completed,
     promotions:first.metrics.promotions,socialPromotions:first.metrics.socialPromotions,fingerprint:first.fingerprint,
     ...(npcs===1000?{provisionalBudget:{wallLimitMs:days===1?5000:35000,rssLimitKiB:512*1024,
      wallWithinLimit:coreWallMs<=(days===1?5000:35000),rssWithinLimit:peakRssKiB<=512*1024}}:{})});
   }
  }
 }
}
function printWorker(){
 const npcs=Number(args[1]),days=Number(args[2]),mode=args[3];
 console.log(JSON.stringify(measureIndexedScaleCase({npcs,days,mode})));
}

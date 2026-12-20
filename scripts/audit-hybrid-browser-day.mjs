// Real UI audit, isolated browser profiles. Never imported by the game.
// Run with the optional Playwright QA dependency and a running local server.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium,devices} from 'playwright';
import {loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';

const option=name=>process.argv.find(a=>a.startsWith('--'+name+'='))?.split('=')[1];
const size=Number(option('size'));
const days=Number(option('days')??1),checkpointDay=Number(option('checkpoint-day')??0);
const acceptFirst=process.argv.includes('--accept-first-invitation'),compareFile=option('compare');
assert(Number.isSafeInteger(days)&&days>=1&&days<=7,'Invalid audit duration');
assert(Number.isSafeInteger(checkpointDay)&&checkpointDay>=0&&checkpointDay<days,'Invalid checkpoint day');
const mobile=process.argv.includes('--mobile');
const cpuSlowdown=Number(option('cpu-slowdown')??1);
assert([1,4].includes(cpuSlowdown),'Use --cpu-slowdown=1 or --cpu-slowdown=4');
assert([100,250,500,1000].includes(size),'Invalid audit population');
const label=(mobile?'mobile-emulated':'desktop')+'-'+size+(days===1&&!acceptFirst?'':'-days-'+days+'-checkpoint-'+checkpointDay+(acceptFirst?'-accept':''))+(cpuSlowdown===1?'':'-cpu'+cpuSlowdown);
const dir='browser-results';
const saveKey='routinebound-hybrid-pilot-v1',normalKey='routinebound-minute-lab-v2';
const report={label,size,days,checkpointDay,acceptFirst,cpuSlowdown,sha:process.env.GITHUB_SHA??null,node:process.version,
 scope:'actual pilot UI; scheduled days; deterministic visible choices; emulation is not physical Android',
 complete:false,decisions:[],samples:[],longTasks:[]};
await mkdir(dir,{recursive:true});
let browser,page,cdp,midRaw=null;
const priorSegments=[];
const percentile=(values,p)=>{const a=[...values].sort((a,b)=>a-b);return a.length?a[Math.ceil(a.length*p)-1]:null;};
const clock=async()=>Number(await page.locator('#p-clock').getAttribute('data-minute'));
const status=()=>page.locator('#p-status').textContent();
const idle=()=>page.waitForFunction(()=>!document.getElementById('p-save').disabled&&document.getElementById('p-pause').disabled,{},{timeout:180000});
const heap=async()=>{const {usedSize,totalSize}=await cdp.send('Runtime.getHeapUsage');return {usedBytes:usedSize,totalBytes:totalSize};};
const readSave=()=>page.evaluate(k=>localStorage.getItem(k),saveKey);
const save=async()=>{
 await page.click('#p-save');
 await page.waitForFunction(()=>document.getElementById('p-storage').textContent.includes('al día'));
 const raw=await readSave();
 assert(raw,'Missing checkpoint');
 return raw;
};
async function collect(){
 if(!page||page.isClosed())return;
 const data=await page.evaluate(()=>window.__dayQA?{
  samples:window.__dayQA.samples,longTasks:window.__dayQA.longTasks,
  longTaskSupported:window.__dayQA.longTaskSupported,begin:window.__dayQA.begin,
  now:performance.now()
 }:null);
 if(!data)return;
 const segment={samples:data.samples,longTasks:data.longTasks.filter(t=>data.begin!==null&&t.start>=data.begin),longTaskSupported:data.longTaskSupported,wallMs:data.begin===null?0:data.now-data.begin};
 const segments=[...priorSegments,segment];
 report.samples=segments.flatMap(x=>x.samples);
 report.longTasks=segments.flatMap(x=>x.longTasks);
 report.longTaskSupported=segments.every(x=>x.longTaskSupported);
 report.browserAdvanceWallMs=data.begin===null?null:segments.reduce((n,x)=>n+x.wallMs,0);
 const times=report.samples.map(x=>x.engineDetailMs).filter(Number.isFinite);
 const dom=report.samples.map(x=>x.domMs).filter(Number.isFinite);
 const observedHeap=report.samples.map(x=>x.heapBytes).filter(Number.isFinite);
 report.metrics={committedBlocks:times.length,p50EngineDetailMs:percentile(times,.5),
  p95EngineDetailMs:percentile(times,.95),maxEngineDetailMs:times.length?Math.max(...times):null,
  p95DomMs:percentile(dom,.95),p95EnginePlusDomMs:percentile(report.samples.filter(x=>Number.isFinite(x.engineDetailMs)&&Number.isFinite(x.domMs)).map(x=>x.engineDetailMs+x.domMs),.95),
  longTaskCount:report.longTaskSupported?report.longTasks.length:null,
  maxLongTaskMs:report.longTaskSupported?Math.max(0,...report.longTasks.map(x=>x.duration)):null,
  sampledUsedJsHeapPeakBytes:observedHeap.length?Math.max(...observedHeap):null,
  distinctPlaces:[...new Set(report.samples.map(x=>x.place))],
  distinctActivities:[...new Set(report.samples.map(x=>x.activity))]};
 return segment;
}
try{
 browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{})});
 const context=await browser.newContext(mobile?{...devices['Pixel 7']}:{viewport:{width:1280,height:900}});
 await context.addInitScript(()=>{
  const q=window.__dayQA={samples:[],longTasks:[],begin:null,last:0,
   longTaskSupported:PerformanceObserver.supportedEntryTypes.includes('longtask')};
  if(q.longTaskSupported)new PerformanceObserver(list=>{
   for(const e of list.getEntries())q.longTasks.push({start:e.startTime,duration:e.duration});
  }).observe({type:'longtask',buffered:true});
  // Observe only rendered, committed clock changes. One callback after a
  // synchronous render, no CDP or Playwright polling inside engine steps.
  const attach=()=>{
   const c=document.getElementById('p-clock');
   if(!c)return;
   new MutationObserver(()=>{
    const minute=Number(c.dataset.minute);
    if(q.begin===null||!Number.isSafeInteger(minute)||minute<=q.last)return;
    const timing=document.getElementById('p-timing');
    const dom=document.getElementById('p-render').textContent.match(/([0-9.]+) ms/);
    const value=Number(timing.dataset.totalMs);
    q.samples.push({minute,delta:minute-q.last,engineDetailMs:Number.isFinite(value)?value:null,
     domMs:dom?Number(dom[1]):null,heapBytes:performance.memory?.usedJSHeapSize??null,
     place:document.getElementById('p-place').textContent,
     activity:document.getElementById('p-activity').textContent});
    q.last=minute;
   }).observe(c,{attributes:true,attributeFilter:['data-minute']});
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true});else attach();
 });
 page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 cdp=await context.newCDPSession(page);
 if(cpuSlowdown!==1)await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpuSlowdown});
 report.chromium=browser.version();
 await page.goto('http://127.0.0.1:8080/hybrid-pilot.html');
 await page.evaluate(k=>localStorage.setItem(k,'ordinary-sentinel'),normalKey);
 await page.selectOption('#p-size',String(size));
 const setup=performance.now();
 await page.click('#p-start');
 await page.waitForSelector('#p-clock[data-minute="0"]',{state:'visible',timeout:120000});
 report.startupWallMs=performance.now()-setup;
 report.heapBefore=await heap();
 // Same opt-in policy for each cohort; no hidden commands or state edits.
 await page.click('#p-initiative');
 assert.equal(await status(),'Acción confirmada.');
 await page.evaluate(()=>{window.__dayQA.begin=performance.now();window.__dayQA.last=0;});
 const begin=performance.now(),goal=days*1440,checkpoint=checkpointDay*1440;
 for(let attempts=0;await clock()<goal;attempts++){
  assert(attempts<500,'Too many pauses or no progress');
  const from=await clock();
  if(checkpoint>0&&from===checkpoint&&midRaw===null){
   await page.waitForTimeout(100);
   priorSegments.push(await collect());
   midRaw=await save();
   const saved=loadMinuteGame(midRaw);
   assert.equal(saved.timeline.minute,checkpoint);
   assert.equal(activePopulationIds(saved.population).length,size);
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),normalKey),'ordinary-sentinel');
   await page.reload();
   await page.waitForSelector('#p-clock[data-minute="'+checkpoint+'"]',{state:'visible',timeout:120000});
   assert.equal(await readSave(),midRaw,'Reload modified intermediate bytes');
   assert.deepEqual(loadMinuteGame(await save()),saved,'Intermediate reload changed facts');
   midRaw=await readSave();
   report.checkpoint={minute:checkpoint,population:size,bytes:Buffer.byteLength(midRaw)};
   await page.evaluate(m=>{window.__dayQA.begin=performance.now();window.__dayQA.last=m;},checkpoint);
  }
  const remaining=(checkpoint>0&&midRaw===null?checkpoint:goal)-from;
  const button=remaining>=1440?'day':remaining>=60?'hour':remaining>=15?'plus15':remaining>=5?'plus5':'plus1';
  await page.click('#p-'+button,{timeout:10000});
  await idle();
  const to=await clock(),message=await status();
  assert(to>=from&&to<=goal,'Clock reversed or overshot target');
  if(await page.locator('#p-event').isVisible()){
   report.decisions.push({minute:to,type:'event',choice:'decline'});
   await page.click('#p-event-reject');
   assert.equal(await status(),'Acción confirmada.');
  }else if(await page.locator('#p-invitation').isVisible()){
   const accept=acceptFirst&&!report.decisions.some(d=>d.type==='invitation'&&d.choice==='accept');
   report.decisions.push({minute:to,type:'invitation',choice:accept?'accept':'decline'});
   await page.click(accept?'#p-invitation-accept':'#p-invitation-reject');
   assert.equal(await status(),'Acción confirmada.');
  }else{
   assert.equal(message,'Salto completado.','Blocked by actual pilot: '+message+' at '+to);
   assert(to>from,'No confirmed progress');
  }
 }
 report.wallMs=performance.now()-begin;
 await page.waitForTimeout(100); // drain buffered long-task entries
 await collect();
 assert.equal(await clock(),goal);
 assert(report.samples.length>=96*days,'Missing committed block samples');
 assert(report.samples.every(x=>x.delta>0&&x.delta<=15&&Number.isFinite(x.engineDetailMs)&&Number.isFinite(x.domMs)));
 assert.equal(report.samples.reduce((a,x)=>a+x.delta,0),goal);
 assert(report.metrics.distinctPlaces.length>1,'Expected actual player mobility');
 assert.deepEqual(errors,[]);
 report.heapAfterAdvance=await heap();
 assert.equal(await readSave(),midRaw,'Unexpected automatic save');
 const t=performance.now(),raw=await save();
 report.saveWallMs=performance.now()-t;
 report.saveChars=raw.length;
 report.saveBytesUtf8=Buffer.byteLength(raw,'utf8');
 const world=loadMinuteGame(raw);
 assert.equal(world.timeline.minute,goal);
 const ids=activePopulationIds(world.population);
 assert.equal(ids.length,size);
 // Packed NPC records intentionally omit a second clock. The canonical
 // save path verifies each private entry minute before packing; the loader
 // validates every record against the shared clock. Check the public
 // reconstruction contract, not an invented stored timeline.
 for(const id of ids){
  const record=world.population.actors[id];
  assert(Object.hasOwn(record,'activity')&&!Object.hasOwn(record,'timeline'),'Invalid packed NPC '+id);
  const actor=npcActor(world,id);
  assert(actor,'Missing NPC '+id);
  assert.equal(actor.timeline.minute,goal,'Shared NPC clock '+id);
  assert.deepEqual(actor.timeline.activity,record.activity,'NPC activity reconstruction '+id);
 }
 report.final={minute:goal,population:ids.length,playerMoneyCents:world.moneyCents,playerPlace:world.place};
 const values=Object.values(world.encounters?.history??{});
 report.playerEncounterSessions=values.reduce((n,v)=>n+v.sessions,0);
 report.playerEncounterMinutes=values.reduce((n,v)=>n+v.minutes,0);
 if(acceptFirst){
  assert.equal(report.decisions.filter(x=>x.type==='invitation'&&x.choice==='accept').length,1);
  assert.equal(report.playerEncounterSessions,1,'Accepted encounter was lost or counted twice');
  assert(report.playerEncounterMinutes>0);
 }
 // Ignore object-member insertion order only; all arrays retain order and
 // all saved values (including packed NPC records) contribute to the hash.
 const canonical=JSON.stringify(JSON.parse(raw),(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)
  ?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);
 report.finalFactsSha256=createHash('sha256').update(canonical).digest('hex');
 if(compareFile){
  const paired=JSON.parse(await readFile(compareFile,'utf8'));
  assert(paired.complete&&paired.sha&&paired.sha===report.sha,'Comparison requires the same verified SHA');
  assert(paired.days===days&&paired.size===size&&paired.acceptFirst===acceptFirst&&(paired.checkpointDay===0)!==(checkpointDay===0)
   &&(paired.cpuSlowdown??1)===cpuSlowdown&&paired.label.startsWith(mobile?'mobile-emulated':'desktop'),'Not a matched reload comparison');
  assert.deepEqual(report.decisions,paired.decisions);
  assert.deepEqual(report.final,paired.final);
  assert.equal(report.playerEncounterSessions,paired.playerEncounterSessions);
  assert.equal(report.playerEncounterMinutes,paired.playerEncounterMinutes);
  assert.equal(report.finalFactsSha256,paired.finalFactsSha256,'Reload changed final canonical facts');
  report.parityVerified=true;
 }
 await page.screenshot({path:dir+'/'+label+'.png',fullPage:true});
 const reload=performance.now();
 await page.reload();
 await page.waitForSelector('#p-clock[data-minute="'+goal+'"]',{state:'visible',timeout:120000});
 report.reloadWallMs=performance.now()-reload;
 assert.equal(await readSave(),raw,'Reload modified stored bytes');
 assert.equal(await page.evaluate(k=>localStorage.getItem(k),normalKey),'ordinary-sentinel');
 const savedAgain=await save();
 assert.deepEqual(loadMinuteGame(savedAgain),world,'Checkpoint round-trip changed facts');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow');
 assert.deepEqual(errors,[]);
 report.heapAfterReload=await heap();
 report.complete=true;
 console.log('HYBRID_BROWSER_DAY '+JSON.stringify({...report,samples:undefined,longTasks:undefined}));
}catch(error){
 report.error=String(error?.stack??error);
 if(!report.samples.length)await collect().catch(()=>{});
 if(page&&!page.isClosed()){
  report.stoppedMinute=await clock().catch(()=>null);
  report.stoppedStatus=await status().catch(()=>null);
  await page.screenshot({path:dir+'/'+label+'-failure.png',fullPage:true}).catch(()=>{});
 }
 console.error('HYBRID_BROWSER_DAY_FAILURE '+JSON.stringify({...report,samples:undefined,longTasks:undefined}));
 throw error;
}finally{
 await writeFile(dir+'/'+label+'.json',JSON.stringify(report,null,2));
 await browser?.close();
}

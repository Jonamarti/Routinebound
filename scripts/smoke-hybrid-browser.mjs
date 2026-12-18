// Optional real-browser smoke. Playwright is installed only by the
// dedicated QA workflow, not by normal runtime/package installation.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {pilotEncounterFixture} from './hybrid-pilot-fixture.mjs';
const mobile=process.argv.includes('--mobile'),size=mobile?100:1000,label=mobile?'mobile-emulated':'desktop';
const browser=await chromium.launch({headless:true});
let page=null;
await mkdir('browser-results',{recursive:true});
try{
 const context=await browser.newContext(mobile?{...devices['Pixel 7']}:{viewport:{width:1280,height:900}});
 page=await context.newPage();const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8080/hybrid-pilot.html');
 await page.evaluate(()=>localStorage.setItem('routinebound-minute-lab-v2','ordinary-sentinel'));
 await page.selectOption('#p-size',String(size));await page.click('#p-start');
 await page.waitForSelector('#p-clock[data-minute="0"]',{state:'visible',timeout:60000});
 const samples=[];
 for(let i=1;i<=8;i++){
  const t=performance.now();await page.click('#p-plus15');
  await page.waitForSelector('#p-clock[data-minute="'+i*15+'"]',{state:'visible',timeout:60000});
  await page.waitForFunction(()=>!document.getElementById('p-plus15').disabled);
  const totalMs=Number(await page.locator('#p-timing').getAttribute('data-total-ms'));
  assert(Number.isFinite(totalMs)&&totalMs>=0);samples.push({minute:i*15,totalMs,automationWallMs:performance.now()-t});
 }
 assert.equal(await page.evaluate(()=>localStorage.getItem('routinebound-hybrid-pilot-v1')),null);
 await page.click('#p-save');await page.waitForFunction(()=>document.getElementById('p-storage').textContent.includes('al día'));
 const before=await page.evaluate(()=>localStorage.getItem('routinebound-hybrid-pilot-v1'));
 assert.equal(JSON.parse(before).timeline.minute,120);
 await page.reload();await page.waitForSelector('#p-clock[data-minute="120"]',{state:'visible',timeout:60000});
 assert.equal(await page.evaluate(()=>localStorage.getItem('routinebound-hybrid-pilot-v1')),before);
 assert.equal(await page.evaluate(()=>localStorage.getItem('routinebound-minute-lab-v2')),'ordinary-sentinel');
 await page.click('#p-plus5');await page.waitForSelector('#p-clock[data-minute="125"]',{state:'visible'});
 // Stop after the first actual committed prefix of a longer UI jump.
 // MutationObserver runs between tasks, before the next timer's dispatch.
 const paused=await page.evaluate(()=>new Promise((resolve,reject)=>{
  const clock=document.getElementById('p-clock'),start=Number(clock.dataset.minute);
  const timeout=setTimeout(()=>{observer.disconnect();reject(Error('No committed prefix to pause'));},30000);
  const observer=new MutationObserver(()=>{
   const minute=Number(clock.dataset.minute);
   if(minute<=start)return;
   observer.disconnect();clearTimeout(timeout);document.getElementById('p-pause').click();resolve(minute);
  });
  observer.observe(clock,{attributes:true,attributeFilter:['data-minute']});
  document.getElementById('p-hour').click();
 }));
 assert.equal(paused,135);
 await page.waitForFunction(()=>document.getElementById('p-status').textContent.startsWith('Pausa.'));
 // Check the stopped clock after an event-loop turn, not just during render.
 await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,50)));
 assert.equal(await page.locator('#p-clock').getAttribute('data-minute'),'135');
 await page.click('#p-save');await page.waitForFunction(()=>document.getElementById('p-storage').textContent.includes('al día'));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('routinebound-hybrid-pilot-v1')).timeline.minute),135);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow');
 assert.deepEqual(errors,[]);
 await page.screenshot({path:'browser-results/'+label+'.png',fullPage:true});
 const ordered=samples.map(x=>x.totalMs).sort((a,b)=>a-b);
 console.log('HYBRID_BROWSER_SMOKE '+JSON.stringify({label,size,samples,p95Ms:ordered[Math.ceil(ordered.length*.95)-1],scope:'eight midnight 15-minute blocks; engine + detail; not full-day or real Android'}));
 await context.close();
 // An independent QA save supplies a real available conversation, rather
 // than relying on a particular NPC happening to be free after midnight.
 const social=await browser.newContext(mobile?{...devices['Pixel 7']}:{viewport:{width:1280,height:900}});
 page=await social.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8080/hybrid-pilot.html');
 await page.evaluate(raw=>localStorage.setItem('routinebound-hybrid-pilot-v1',raw),JSON.stringify(pilotEncounterFixture()));
 await page.reload();await page.waitForSelector('#p-clock[data-minute="1200"]',{state:'visible',timeout:60000});
 await page.selectOption('#p-npc','m');await page.selectOption('#p-duration','10');await page.click('#p-talk');
 await page.waitForFunction(()=>document.getElementById('p-history').textContent.includes('activa: sí'));
 await page.click('#p-plus5');await page.waitForSelector('#p-clock[data-minute="1205"]',{state:'visible'});
 await page.click('#p-save');await page.waitForFunction(()=>document.getElementById('p-storage').textContent.includes('al día'));
 const active=await page.evaluate(()=>JSON.parse(localStorage.getItem('routinebound-hybrid-pilot-v1')));
 assert.equal(active.encounters.active.npcId,'m');assert.equal(active.encounters.history.m,undefined);
 await page.reload();await page.waitForSelector('#p-clock[data-minute="1205"]',{state:'visible'});
 await page.click('#p-plus5');await page.waitForSelector('#p-clock[data-minute="1210"]',{state:'visible'});
 await page.click('#p-save');await page.waitForFunction(()=>document.getElementById('p-storage').textContent.includes('al día'));
 const completed=await page.evaluate(()=>JSON.parse(localStorage.getItem('routinebound-hybrid-pilot-v1')));
 assert.equal(completed.encounters.active,null);assert.equal(completed.encounters.history.m.minutes,10);
 assert.equal(completed.encounters.history.m.sessions,1);assert.deepEqual(errors,[]);
 await page.screenshot({path:'browser-results/'+label+'-conversation.png',fullPage:true});
 console.log('HYBRID_BROWSER_INTERACTION '+JSON.stringify({label,pausedMinute:paused,conversationMinutes:10,conversationSessions:1,reloadedMidEncounter:true}));
 await social.close();
}catch(error){
 if(page&&!page.isClosed())await page.screenshot({path:'browser-results/'+label+'-failure.png',fullPage:true}).catch(()=>{});
 throw error;
}finally{await browser.close();}

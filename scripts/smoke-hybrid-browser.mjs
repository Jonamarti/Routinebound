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
 // A fresh browser context has independent checkpoint bytes, but two actual
 // tabs share the same origin. Hold the native writer lock to guarantee both
 // Save buttons are queued before either can write.
 const race=await browser.newContext(mobile?{...devices['Pixel 7']}:{viewport:{width:1280,height:900}});
 const a=await race.newPage();page=a;a.on('pageerror',e=>errors.push(e.message));
 const url='http://127.0.0.1:8080/hybrid-pilot.html',key='routinebound-hybrid-pilot-v1';
 await a.goto(url);await a.selectOption('#p-size','4');await a.click('#p-start');
 await a.waitForSelector('#p-clock[data-minute="0"]',{state:'visible'});
 assert.equal(await a.evaluate(()=>typeof navigator.locks?.request),'function');
 await a.evaluate(()=>localStorage.setItem('routinebound-minute-lab-v2','ordinary-sentinel'));
 await a.click('#p-save');await a.waitForFunction(()=>document.getElementById('p-storage').textContent.includes('al día'));
 const initial=await a.evaluate(k=>localStorage.getItem(k),key);
 const b=await race.newPage();b.on('pageerror',e=>errors.push(e.message));await b.goto(url);
 await b.waitForSelector('#p-clock[data-minute="0"]',{state:'visible'});
 await Promise.all([a.click('#p-plus5'),b.click('#p-plus15')]);
 await Promise.all([a.waitForSelector('#p-clock[data-minute="5"]',{state:'visible'}),b.waitForSelector('#p-clock[data-minute="15"]',{state:'visible'})]);
 // Store a test-only release function in this page, not the application.
 await a.evaluate(k=>new Promise((resolve,reject)=>{
  navigator.locks.request(k,()=>new Promise(release=>{window.__qaReleaseSaveLock=release;resolve();})).catch(reject);
 }),key);
 try{
  await Promise.all([a.click('#p-save'),b.click('#p-save')]);
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>document.getElementById('p-save').disabled&&document.getElementById('p-save-timing').textContent.includes('pendiente'))));
  assert.equal(await a.evaluate(k=>localStorage.getItem(k),key),initial);
 }finally{await a.evaluate(()=>{window.__qaReleaseSaveLock?.();delete window.__qaReleaseSaveLock;});}
 await Promise.all([a,b].map(p=>p.waitForFunction(()=>!document.getElementById('p-save').disabled)));
 const evidence=await Promise.all([a,b].map(p=>p.evaluate(()=>({minute:Number(document.getElementById('p-clock').dataset.minute),save:document.getElementById('p-save-timing').textContent,storage:document.getElementById('p-storage').textContent}))));
 const winners=evidence.filter(x=>x.save.includes('confirmado')),losers=evidence.filter(x=>x.save.includes('fallido'));
 assert.equal(winners.length,1);assert.equal(losers.length,1);assert.match(losers[0].storage,/Otra pestaña/);assert.match(losers[0].storage,/Cambios sin guardar/);
 const fresh=await race.newPage();fresh.on('pageerror',e=>errors.push(e.message));await fresh.goto(url);
 await fresh.waitForSelector('#p-clock[data-minute="'+winners[0].minute+'"]',{state:'visible'});
 assert.equal(await fresh.evaluate(k=>JSON.parse(localStorage.getItem(k)).timeline.minute,key),winners[0].minute);
 assert.equal(await fresh.evaluate(()=>localStorage.getItem('routinebound-minute-lab-v2')),'ordinary-sentinel');assert.deepEqual(errors,[]);
 console.log('HYBRID_BROWSER_EXCLUSIVE_SAVE '+JSON.stringify({label,evidence,restored:winners[0].minute}));
 await race.close();
}catch(error){
 if(page&&!page.isClosed())await page.screenshot({path:'browser-results/'+label+'-failure.png',fullPage:true}).catch(()=>{});
 throw error;
}finally{await browser.close();}

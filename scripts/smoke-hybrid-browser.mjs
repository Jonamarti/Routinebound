// Optional real-browser smoke. Playwright is installed only by the
// dedicated QA workflow, not by normal runtime/package installation.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
const mobile=process.argv.includes('--mobile'),size=mobile?100:1000,label=mobile?'mobile-emulated':'desktop';
const browser=await chromium.launch({headless:true});
await mkdir('browser-results',{recursive:true});
try{
 const context=await browser.newContext(mobile?{...devices['Pixel 7']}:{viewport:{width:1280,height:900}});
 const page=await context.newPage(),errors=[];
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
 await page.click('#p-save');await page.waitForFunction(()=>document.getElementById('p-storage').textContent.includes('al día'));
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow');
 assert.deepEqual(errors,[]);
 await page.screenshot({path:'browser-results/'+label+'.png',fullPage:true});
 const ordered=samples.map(x=>x.totalMs).sort((a,b)=>a-b);
 console.log('HYBRID_BROWSER_SMOKE '+JSON.stringify({label,size,samples,p95Ms:ordered[Math.ceil(ordered.length*.95)-1],scope:'eight midnight 15-minute blocks; engine + detail; not full-day or real Android'}));
 await context.close();
}finally{await browser.close();}

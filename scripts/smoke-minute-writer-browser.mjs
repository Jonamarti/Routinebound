// Optional browser smoke. Start the repository's local server first (npm start).
// Use the existing QA Playwright installation; no runtime dependency is added.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {minuteSaveKey} from '../web/minute-lab.mjs';
const {chromium,devices}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const url='http://127.0.0.1:8080',mobile=process.argv.includes('--mobile');
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
const id='11111111-1111-4111-8111-111111111111',id2='22222222-2222-4222-8222-222222222222';
const key=id=>'routinebound-recovery-v1:'+id+':'+minuteSaveKey;
const options=mobile?{...devices['Pixel 7']}:{viewport:{width:1280,height:900}};
const raw=JSON.stringify(createMinuteGame({food:true,walking:true,minute:100}));
const errors=[];
async function open(ctx,id=''){
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.goto(url+'/minute.html'+(id?'?recovery='+id:''));
 await p.waitForFunction(()=>document.querySelector('#m-clock')?.textContent?.trim()||document.querySelector('main [role=alert]')?.textContent?.trim());
 return p;
}
async function seed(ctx,copyRaw=raw){
 const p=await ctx.newPage();await p.goto(url+'/minute-recovery.html');
 await p.evaluate(([main,k1,k2,raw,copy])=>{localStorage.setItem(main,raw);localStorage.setItem(k1,copy);localStorage.setItem(k2,raw)},[minuteSaveKey,key(id),key(id2),raw,copyRaw]);await p.close();
}
const enabled=async p=>await p.locator('#m-plus1').count()===1&&await p.locator('#m-plus1').isEnabled();
const stored=(p,k)=>p.evaluate(k=>localStorage.getItem(k),k);
try{
 const ctx=await browser.newContext(options);await seed(ctx);
 const a=await open(ctx,id),b=await open(ctx,id),c=await open(ctx,id2),n=await open(ctx);
 assert(await enabled(a));assert(await enabled(c));assert(await enabled(n));assert.equal(await enabled(b),false);
 await a.locator('#m-plus1').click();await a.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).timeline.minute===101,key(id));
 assert.equal(await stored(a,minuteSaveKey),raw);assert.equal(await stored(a,key(id2)),raw);
 await a.close();await b.reload();await b.waitForFunction(()=>document.querySelector('#m-clock')?.textContent?.trim());assert(await enabled(b));
 await b.locator('#m-plus1').click();await b.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).timeline.minute===102,key(id));
 const dup=await open(ctx);assert.equal(await enabled(dup),false);assert.equal(await stored(b,minuteSaveKey),raw);await ctx.close();
 const fallback=await browser.newContext({...options,acceptDownloads:true});
 await fallback.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
 const state=JSON.parse(raw),copyRaw=JSON.stringify(executeMinuteCommand(state,{type:'routine.advance',minutes:1}).state);
 await seed(fallback,copyRaw);
 for(const [which,k,expected] of [['',minuteSaveKey,raw],[id,key(id),copyRaw]]){
  const p=await open(fallback,which);assert.equal(await enabled(p),false);
  assert.match(await p.locator('main [role=alert]').innerText(),/no permite garantizar/);
  const control=p.getByRole('button',{name:'Descargar último guardado confirmado'});
  const [download]=await Promise.all([p.waitForEvent('download'),control.click()]);
  assert.equal(await readFile(await download.path(),'utf8'),expected);
  assert.equal(await stored(p,k),expected);assert.equal(await stored(p,minuteSaveKey),raw);await p.close();
 }
 assert.deepEqual(errors,[]);await fallback.close();console.log('MINUTE_WRITER_SMOKE '+(mobile?'mobile-emulated':'desktop')+' passed');
}finally{await browser.close();}

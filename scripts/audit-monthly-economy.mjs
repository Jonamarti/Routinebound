// #123 E: actual monthly economy, not the legacy daily-pay regression soak.
// Run on CI; no cash gifts, free meals, artificial rest, or forced clock.
// The stress case modifies opening balances only, explicitly in the fixture.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHybridPilotWorld} from '../web/application/hybrid-pilot-session.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {executeMinuteCommand,validateMinuteGame,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {NEED_SCALE} from '../web/domain/minute-needs.mjs';
import {isFoodBlock} from '../web/domain/minute-food-plan.mjs';
import {preparedPortionsAt} from '../web/domain/minute-food.mjs';
import {createFoodBank,foodBankRules} from '../web/domain/food-bank.mjs';
import {forkBankAccess} from './observe-alex-bank-access.mjs';
import {runMorningBankVisit} from './run-morning-bank-visit.mjs';
import {intakeCheckpoint,consumedWithin} from '../web/debug/nutrition-intake.mjs';

const args=Object.fromEntries(process.argv.slice(2).map(a=>{
 const m=/^--(mode|npcs|days|scenario|aid|donation|access|morning)=(.+)$/.exec(a);assert(m,'Unknown argument '+a);return [m[1],m[2]];
}));
const mode=args.mode??'hybrid',npcs=Number(args.npcs??100),days=Number(args.days??90),scenario=args.scenario??'default';
assert(['granular','hybrid'].includes(mode)&&[100,500].includes(npcs)&&['default','stress'].includes(scenario));
assert(Number.isSafeInteger(days)&&days>0&&days<=90);
const aid=args.aid??'off';
assert(['off','reserves','bank'].includes(aid));
const donation=args.donation===undefined?null:Number(args.donation);
assert(donation===null||(aid==='bank'&&scenario==='stress'&&npcs===500&&[60,120].includes(donation)));
const morning=args.morning??null;
assert(morning===null||(['walk','collect'].includes(morning)&&args.access===undefined&&aid==='bank'&&donation===60&&mode==='hybrid'));
const probes=(morning?Array.from({length:11},(_,i)=>i*3*1440+480):args.access===undefined?[]:[0,14,29].flatMap(day=>[480,720,960].map(minute=>day*1440+minute))).filter(m=>m<days*1440);
assert(args.access===undefined||(args.access==='alex'&&aid==='bank'&&donation!==null&&mode==='hybrid'));
let probeAt=0;
const name=mode+'-'+npcs+'-'+scenario+(args.aid?'-'+aid:'')+(donation===null?'':'-supply'+donation)+(morning?'-morning-'+morning:probes.length?'-access':''),dir='monthly-economy-results';
const options={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,cacheOwnedValidation:true};
const sum=(values)=>values.reduce((n,x)=>n+BigInt(x),0n);
const receiptSum=(rows,key)=>sum((rows??[]).map(x=>x[key]));
const min=values=>values.reduce((a,b)=>a<b?a:b);
const asString=n=>n.toString();
const round=n=>Math.round(n*100)/100;
let world=createHybridPilotWorld(npcs),owner=null,ids=activePopulationIds(world.population);
assert.equal(ids.length,npcs);
const stressed=[];
if(scenario==='stress'){
 world.moneyCents='0';stressed.push('p');
 // Explicit fixture, not a population-wide rebalance or a production rule.
 for(const [i,id] of ids.entries())if(i%10===0){world.population.actors[id].moneyCents='0';stressed.push(id);}
}
// Use the real activation commands only. Alex can still collect manually in
// the game; this experiment deliberately does not script a visit for Alex.
for(const type of aid==='off'?[]:aid==='reserves'?['npcFood.enable']:['npcFood.enable','foodBank.enable']){
 const result=executeMinuteCommand(world,{type});
 assert(result.ok,type+': '+result.code+': '+result.error);
 assert.equal(result.state.timeline.minute,world.timeline.minute);
 assert.equal(result.state.moneyCents,world.moneyCents);
 world=result.state;
}
if(donation!==null){
 const bank=world.foodBank;
 assert.equal(bank.throughMinute,0);
 assert.equal(bank.totalVisits,0);
 assert.deepEqual(bank.rules,foodBankRules);
 world={...world,foodBank:createFoodBank({minute:bank.activatedAt,id:bank.id,place:bank.place,
  rules:{dailyDonationPortions:donation}}).bank};
}
validateMinuteGame(world);
const actors=s=>[['p',s],...ids.map(id=>[id,npcActor(s,id)])];
const stats=new Map(actors(world).map(([id,a])=>[id,{initialCents:a.moneyCents,earned:0n,paid:0n,netOther:0n,paidMinutes:0,
 settlements:0,minCash:BigInt(a.moneyCents),minHealth:a.needs.health,firstNegative:null,firstHunger:null,firstZeroHealth:null}]));
const report={schema:1,sha:process.env.GITHUB_SHA??null,name,mode,npcs,days,scenario,aid,donation,stressed,bankRules:world.foodBank?.rules??null,
 scope:'actual monthly-pay world; 24h headless commands, hybrid detail reconciled after each command, no browser/physical device measurements',
 decisionPolicy:'decline optional offers; cancel blocked food activity only via ordinary command; otherwise record the blockage without advancing forcibly',
 complete:false,morning,accessProbes:[],decisions:[],daily:[],intakeDays:[],blockage:null,errors:[]};
const intake=()=>new Map(actors(world).map(([id,a])=>[id,intakeCheckpoint(id,a)]));
let priorIntake=intake();
function intakeDay(){
 const next=intake();
 const rows=[...next].map(([id,a])=>consumedWithin(priorIntake.get(id),a));
 priorIntake=next;
 return {minute:clock(),rows};
}
let startWall=performance.now(),commands=0,advances=0;
const clock=()=>world.timeline.minute;
const decisionSum=(r,key)=>receiptSum(r[key],'amountCents');
function account(before,after,r){
 const elapsed=after.timeline.minute-before.timeline.minute;
 assert.equal(r.elapsed,elapsed);
 assert(elapsed>0);
 const old=new Map(actors(before));
 for(const [id,a] of actors(after)){
  const b=old.get(id),s=stats.get(id);
  const x=id==='p'?r:mode==='granular'?r.npcReports[id]:r.populationAdvance.reports[id];
  assert(x,'Missing report '+id);
  assert.equal(x.elapsed,elapsed);
  assert.equal(Object.values(x.activityMinutes).reduce((n,v)=>n+v,0),elapsed);
  const compactReport=id!=='p'&&mode==='hybrid';
  const cash=compactReport?sum(Object.values(x.ledger)):receiptSum(x.receipts,'deltaCents');
  const payrollCash=compactReport?BigInt(x.ledger['payroll.payment']??'0'):
   receiptSum(x.receipts.filter(e=>e.reason==='payroll.payment'),'deltaCents');
  const earned=compactReport?BigInt(x.payroll?.accruedCents??'0'):decisionSum(x,'payrollAccruals');
  const paid=compactReport?BigInt(x.payroll?.paidCents??'0'):decisionSum(x,'payrollPayments');
  assert.equal(BigInt(a.moneyCents)-BigInt(b.moneyCents),cash,'Cash conservation '+id);
  assert.equal(BigInt(a.monthlyPayroll.pendingCents)-BigInt(b.monthlyPayroll.pendingCents),earned-paid,'Payroll conservation '+id);
  assert.equal(payrollCash,paid,'Payroll cash settlement '+id);
  assert.equal(a.monthlyPayroll.throughMinute,after.timeline.minute,'Payroll clock '+id);
  assert.equal(a.payrollRemainder,0);
  assert(compactReport?!Object.hasOwn(x.ledger,'activity.income'):!x.receipts.some(e=>e.reason==='activity.income'),'Immediate wage leaked '+id);
  const last=a.monthlyPayroll.lastReceipt,prior=b.monthlyPayroll.lastReceipt;
  if(last&&last.payMinute!==prior?.payMinute){
   assert(last.payMinute>before.timeline.minute&&last.payMinute<=after.timeline.minute);
   assert.equal(BigInt(last.amountCents),paid,'Last payment receipt '+id);
   s.settlements++;
  }else assert.equal(paid,0n,'Payment without new receipt '+id);
  s.earned+=earned;s.paid+=paid;s.netOther+=cash-paid;s.paidMinutes+=x.paid;
  assert.equal(BigInt(a.moneyCents),BigInt(s.initialCents)+s.paid+s.netOther,'Cumulative cash '+id);
  assert.equal(BigInt(a.monthlyPayroll.pendingCents),s.earned-s.paid,'Cumulative pending '+id);
 }
}
function observe(){
 const all=actors(world),minute=clock();
 for(const [id,a] of all){
  const s=stats.get(id),cash=BigInt(a.moneyCents);
  if(cash<s.minCash)s.minCash=cash;
  s.minHealth=Math.min(s.minHealth,a.needs.health);
  if(cash<0n&&s.firstNegative===null)s.firstNegative=minute;
  if(a.needs.satiety<15*NEED_SCALE&&s.firstHunger===null)s.firstHunger=minute;
  if(a.needs.health===0&&s.firstZeroHealth===null)s.firstZeroHealth=minute;
 }
 const p=world,b=p.foodBank;
 const servedPreviousDay=donation!==null&&minute>0?Object.entries(b.lastVisitByActor)
  .filter(([,at])=>at>=minute-1440&&at<minute).map(([id])=>id).sort():null;
 const reserves=all.flatMap(([,a])=>a.npcFood?[a.npcFood]:[]);
 const npcFood=Object.fromEntries(['reserve','purchased','donated','consumed'].map(key=>
  [key,reserves.reduce((total,row)=>total+row[key],0)]));
 assert.equal(npcFood.reserve+npcFood.consumed,npcFood.purchased+npcFood.donated);
 return {minute,day:minute/1440,player:{cashCents:p.moneyCents,pendingCents:p.monthlyPayroll.pendingCents,
  lastReceipt:p.monthlyPayroll.lastReceipt,health:round(p.needs.health/NEED_SCALE),satiety:round(p.needs.satiety/NEED_SCALE),
  prepared:p.food?preparedPortionsAt(p.food,minute):null},
  negativeBalances:all.filter(([,a])=>BigInt(a.moneyCents)<0n).length,
  criticalHunger:all.filter(([,a])=>a.needs.satiety<15*NEED_SCALE).length,
  npcFood,
  bank:b?{...(donation!==null?{servedPreviousDay}:{}),visits:b.totalVisits,supplied:b.supplied,given:b.given,waste:b.waste,
   stock:Object.fromEntries(Object.keys(b.supplied).map(key=>[key,b.supplied[key]-b.given[key]-b.waste[key]]))}:null,
  zeroHealth:all.filter(([,a])=>a.needs.health===0).length,
  minHealth:round(Math.min(...all.map(([,a])=>a.needs.health))/NEED_SCALE),
  minCashCents:asString(min(all.map(([,a])=>BigInt(a.moneyCents)))),
  totalCashCents:asString(sum(all.map(([,a])=>a.moneyCents))),
  totalPendingCents:asString(sum(all.map(([,a])=>a.monthlyPayroll.pendingCents))),
  totalPaidCents:asString(sum([...stats.values()].map(s=>s.paid))),
  totalEarnedCents:asString(sum([...stats.values()].map(s=>s.earned))),
  settlements:[...stats.values()].reduce((n,s)=>n+s.settlements,0),
  saveBytes:Buffer.byteLength(JSON.stringify(world))};
}
function execute(command){
 commands++;
 const before=world;
 const r=owner?owner.execute(command):executeMinuteCommand(before,command);
 if(!r.ok){
  // A rejected command must preserve the entire previously confirmed world.
  assert.deepEqual(owner?owner.snapshot():r.state,before);
  throw Object.assign(new Error('Rejected '+command.type+' at '+clock()+': '+r.code),{code:r.code});
 }
 const next=r.state;
 assert(next,'Missing canonical response');
 assert.deepEqual(activePopulationIds(next.population),ids);
 if(r.elapsed){account(before,next,r);advances++;}
 else{
  assert.equal(next.timeline.minute,before.timeline.minute);
  // Only free decisions/cancellation are issued below, never a cash gift.
  for(const [id,a] of actors(next)){
   const b=id==='p'?before:npcActor(before,id);
   assert.equal(a.moneyCents,b.moneyCents,'Zero-time cash '+id);
   assert.deepEqual(a.monthlyPayroll,b.monthlyPayroll,'Zero-time payroll '+id);
  }
 }
 world=next;
 if(owner)owner.reconcilePlayerDetail();
 return r;
}
function checkpoint(){
 const raw=owner?owner.saveCanonical():JSON.stringify(world);
 const restored=loadMinuteGame(raw);assert.deepEqual(restored,world,'Canonical roundtrip');
 if(owner){
  owner=loadHybridPlayerTransactionLab(raw,options);
  assert.deepEqual(owner.snapshot(),world,'Hybrid reentry');
  owner.reconcilePlayerDetail();
 }
 world=restored;
}
await mkdir(dir,{recursive:true});
try{
 if(mode==='hybrid'){owner=createHybridPlayerTransactionLab(world,options);owner.reconcilePlayerDetail();}
 report.daily.push(observe());
 for(let d=1;d<=days;d++){
  const target=d*1440;
  let lastMinute=-1,retries=0;
  while(clock()<target){
   if(clock()===lastMinute){if(++retries>4){report.blockage={minute:clock(),code:'NO_PROGRESS'};break;}}
   else{lastMinute=clock();retries=0;}
   if(world.event){
    report.decisions.push({minute:clock(),type:'event',choice:'decline'});
    execute({type:'event.resolve',accept:false});continue;
   }
   if(world.initiative?.pending){
    report.decisions.push({minute:clock(),type:'invitation',choice:'decline'});
    execute({type:'initiative.respond',accept:false});continue;
   }
   if(probeAt<probes.length&&clock()===probes[probeAt]){
    report.accessProbes.push(morning?runMorningBankVisit({execute,read:()=>world,morning}):forkBankAccess(world));
    probeAt++;
   }
   const next=probeAt<probes.length?Math.min(target,probes[probeAt]):target;
   assert(next>clock());
   const r=execute({type:'routine.advance',minutes:next-clock()});
   if(isFoodBlock(r.code)){
    report.decisions.push({minute:clock(),type:'food-block',code:r.code,activity:world.timeline.activity?.id??null});
    if(world.timeline.activity){execute({type:'activity.cancel'});continue;}
    report.blockage={minute:clock(),code:r.code};break;
   }
   if(!r.elapsed&&!world.event&&!world.initiative?.pending){report.blockage={minute:clock(),code:r.code};break;}
   assert(clock()<=target);
  }
  const row=observe();report.daily.push(row);
  if(!report.blockage)report.intakeDays.push(intakeDay());
  if([1,7,14,21,30,31,32,58,59,60,89,90].includes(d)||report.blockage)console.log('MONTHLY_ECONOMY_DAY '+JSON.stringify(row));
  if(report.blockage)break;
  assert.equal(clock(),target);
  // Each reload is a real save/load, not a reconstructed synthetic world.
  if(d%7===0||[31,59,90].includes(d))checkpoint();
 }
 report.complete=clock()===days*1440&&!report.blockage;
 // Observed hardship is a balance result, not a broken accounting invariant.
 // Incomplete clock progress is explicitly reported and fails the audit.
 assert(report.complete,'Economic scenario stopped: '+JSON.stringify(report.blockage));
 assert.equal(probeAt,probes.length);
 if(probes.length)console.log('ALEX_BANK_ACCESS '+JSON.stringify({donation,morning,observations:report.accessProbes}));
}catch(e){
 report.errors.push(String(e?.stack??e));
 if(!report.blockage)report.blockage={minute:clock(),code:e.code??'AUDIT_FAILED'};
 process.exitCode=1;
}finally{
 report.final=observe();report.commands=commands;report.advances=advances;report.wallMs=round(performance.now()-startWall);
 report.actors=Object.fromEntries([...stats].map(([id,s])=>[id,Object.fromEntries(Object.entries(s).map(([k,v])=>[k,typeof v==='bigint'?asString(v):v]))]));
 await writeFile(dir+'/'+name+'.json',JSON.stringify(report,null,2));
 await writeFile(dir+'/'+name+'-world.json',JSON.stringify(world));
 console.log('MONTHLY_ECONOMY_AUDIT '+JSON.stringify({name,complete:report.complete,blockage:report.blockage,final:report.final,
  firstNegativeMinute:min([...stats.values()].map(s=>s.firstNegative??Infinity))===Infinity?null:min([...stats.values()].map(s=>s.firstNegative??Infinity)),
  firstCriticalHungerMinute:min([...stats.values()].map(s=>s.firstHunger??Infinity))===Infinity?null:min([...stats.values()].map(s=>s.firstHunger??Infinity)),
  firstZeroHealthMinute:min([...stats.values()].map(s=>s.firstZeroHealth??Infinity))===Infinity?null:min([...stats.values()].map(s=>s.firstZeroHealth??Infinity)),
  wallMs:report.wallMs,errors:report.errors}));
}

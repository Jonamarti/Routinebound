import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {npcActor,activePopulationIds} from '../web/application/minute-population.mjs';
import {createCompactAgendaPool} from '../web/application/compact-agenda.mjs';
import {compactRoutineResident} from '../web/application/compact-routine.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';

const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const enable=(s,payDay=1)=>run(s,{type:'payroll.monthly.enable',payDay}).state;
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const reload=s=>loadMinuteGame(JSON.stringify(s));
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const total=(rows,key)=>rows.reduce((n,r)=>n+BigInt(r[key]),0n);
const reject=(s,c,code)=>{const r=executeMinuteCommand(s,c);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,s);};

test('legacy salary remains immediately spendable and activation preserves old cash and fractional carry',()=>{
 const original=createMinuteGame({profile:'basic',place:'work'});
 const old=advance(start(original,'work',{duration:15}),15);
 assert.equal(old.state.moneyCents,'45225');
 assert.equal(Object.hasOwn(old.state,'monthlyPayroll'),false);
 assert.equal(Object.hasOwn(old,'payrollAccruals'),false);
 old.state.payrollRemainder=17;
 const s=enable(old.state);
 assert.equal(s.moneyCents,'45225');assert.equal(s.monthlyPayroll.remainder,17);
 assert.equal(s.payrollRemainder,0);assert.equal(s.monthlyPayroll.pendingCents,'0');
 assert.equal(s.monthlyPayroll.activatedAt,15);
 assert.equal(s.monthlyPayroll.lastReceipt,null);
 const r=advance(start(s,'work',{duration:15}),15);
 assert.equal(r.state.moneyCents,'45225');
 assert.equal(r.state.monthlyPayroll.pendingCents,'225');
 assert.equal(r.state.monthlyPayroll.remainder,17);
 assert.deepEqual(r.receipts,[]);assert.equal(total(r.payrollAccruals,'amountCents'),225n);
 assert.equal(r.paid,15);assert.deepEqual(reload(r.state),r.state);
});

test('month boundary pays the last worked minute before housing and preserves the next period',()=>{
 const s=enable(createMinuteGame({profile:'basic',place:'work',minute:1430}),2);
 const a=start(s,'work',{duration:30,practicePercent:50});
 const before=advance(a,9);
 assert.equal(before.state.moneyCents,'45000');assert.equal(before.state.monthlyPayroll.pendingCents,'135');
 const at=advance(reload(before.state),1);
 assert.equal(at.state.timeline.minute,1440);assert.equal(at.state.moneyCents,'43950');
 assert.equal(at.state.monthlyPayroll.pendingCents,'0');
 assert.deepEqual(at.receipts.map(e=>e.reason),['payroll.payment','daily.housing']);
 assert.equal(at.payrollPayments.length,1);assert.equal(at.payrollPayments[0].amountCents,'150');
 const after=advance(reload(at.state),20);
 assert.equal(after.state.moneyCents,'43950');assert.equal(after.state.monthlyPayroll.pendingCents,'300');
 assert.equal(after.payrollPayments.length,0);
 const whole=advance(a,30);
 assert.deepEqual(after.state,whole.state);
 assert.deepEqual([...before.receipts,...at.receipts,...after.receipts],whole.receipts);
 assert.equal(whole.paid,30);assert.equal(whole.practice,15);
});

test('a canceled shift retains only completed paid minutes',()=>{
 const s=enable(createMinuteGame({profile:'basic',place:'work'}));
 const a=advance(start(s,'work',{duration:60}),12);
 const canceled=run(a.state,{type:'activity.cancel'});
 assert.equal(canceled.state.monthlyPayroll.pendingCents,'180');
 assert.equal(canceled.state.moneyCents,s.moneyCents);
 assert.equal(canceled.state.timeline.activity,null);
 assert.equal(canceled.elapsed,0);assert.equal(canceled.state.monthlyPayroll.throughMinute,12);
});

test('pending salary is not spendable for a voluntary purchase',()=>{
 const s=enable(createMinuteGame({profile:'basic',place:'work'}));
 s.moneyCents='0';
 const r=advance(start(s,'work',{duration:60}),60);
 assert.equal(r.state.moneyCents,'0');assert.equal(r.state.monthlyPayroll.pendingCents,'900');
 // Move to the actual home before attempting the meal. Only the fixture
 // changes location; the real activity command performs affordability.
 const atHome={...r.state,place:'home'};
 reject(atHome,{type:'activity.start',id:'eat'},'INSUFFICIENT_FUNDS');
});

test('payroll settles even during an unpaid sleep span crossing midnight',()=>{
 const s=enable(createMinuteGame({profile:'basic',place:'work',minute:1420}),2);
 const a=advance(start(s,'work',{duration:10}),10);
 const home={...a.state,place:'home'};
 const r=advance(start(home,'sleep',{duration:20}),20);
 assert.equal(r.elapsed,20);assert.equal(r.paid,0);
 assert.equal(r.state.moneyCents,'43950');assert.equal(r.state.monthlyPayroll.pendingCents,'0');
 assert.equal(r.payrollPayments[0].amountCents,'150');assert.deepEqual(r.payrollAccruals,[]);
 assert.equal(r.state.monthlyPayroll.throughMinute,1450);
});

test('NPC wages stay independent of Alex and student study does not accrue wages',()=>{
 const world=createMinuteGame({profile:'basic',walking:true,population:true,minute:480,week:weekOf('rest')});
 const s=enable(world,2),r=auto(s,120);
 const m=npcActor(r.state,'m'),f=npcActor(r.state,'f');
 assert.equal(r.state.moneyCents,'45000');assert.equal(r.state.monthlyPayroll.pendingCents,'0');
 assert.equal(m.moneyCents,'45000');assert.equal(m.monthlyPayroll.pendingCents,'900');
 assert.equal(f.moneyCents,'60000');assert.equal(f.monthlyPayroll.pendingCents,'0');
 assert.equal(r.npcReports.m.paid,60);assert.equal(total(r.npcReports.m.payrollAccruals,'amountCents'),900n);
 assert.deepEqual(r.npcReports.m.receipts,[]);
 for(const id of activePopulationIds(r.state.population))assert.equal(npcActor(r.state,id).monthlyPayroll.throughMinute,600);
 const end=auto(reload(r.state),840);
 assert.equal(end.state.timeline.minute,1440);
 for(const id of activePopulationIds(end.state.population)){
  const prior=npcActor(r.state,id),next=npcActor(end.state,id),report=end.npcReports[id];
  const earned=total(report.payrollAccruals??[],'amountCents');
  assert.equal(next.monthlyPayroll.pendingCents,'0');
  assert.equal(BigInt(next.monthlyPayroll.lastReceipt.amountCents),BigInt(prior.monthlyPayroll.pendingCents)+earned);
  assert.equal(total(report.receipts,'deltaCents'),BigInt(next.moneyCents)-BigInt(prior.moneyCents));
  assert.equal(total(report.payrollPayments??[],'amountCents'),BigInt(next.monthlyPayroll.lastReceipt.amountCents));
 }
 assert.deepEqual(reload(end.state),end.state);
});

test('late population activation and new neighbors inherit the calendar without historical wages',()=>{
 const base=enable(createMinuteGame({profile:'basic',walking:true,minute:480}),30);
 const at=auto(base,60).state;
 const idle=at.timeline.activity?run(at,{type:'activity.cancel'}).state:at;
 const s=run(idle,{type:'population.enable'}).state;
 for(const id of activePopulationIds(s.population)){
  const n=npcActor(s,id);assert.equal(n.monthlyPayroll.activatedAt,540);
  assert.equal(n.monthlyPayroll.pendingCents,'0');assert.equal(n.monthlyPayroll.payDay,30);
 }
 const expanded=run(s,{type:'neighborhood.enable'}).state;
 for(const id of activePopulationIds(expanded.population)){
  const n=npcActor(expanded,id);assert.equal(n.monthlyPayroll.activatedAt,540);
  assert.equal(n.monthlyPayroll.pendingCents,'0');
 }
 assert.deepEqual(reload(expanded),expanded);
});

test('mixed payroll policies, wrong clock and duplicate carry reject saved worlds',()=>{
 const s=enable(createMinuteGame({profile:'basic',walking:true,population:true,minute:480}),2);
 const tamper=change=>{const x=structuredClone(s);change(x);assert.throws(()=>reload(x));};
 tamper(x=>delete x.population.actors.m.monthlyPayroll);
 tamper(x=>delete x.monthlyPayroll);
 tamper(x=>x.population.actors.m.monthlyPayroll.payDay=3);
 tamper(x=>x.population.actors.m.monthlyPayroll.throughMinute=481);
 tamper(x=>x.payrollRemainder=1);
 reject(s,{type:'payroll.monthly.enable'},'MONTHLY_PAYROLL_ALREADY_ENABLED');
 const legacy=createMinuteGame({profile:'basic'});
 reject(legacy,{type:'payroll.monthly.enable',payDay:32},'INVALID_MONTHLY_PAYROLL');
 reject(start(legacy,'rest'),{type:'payroll.monthly.enable'},'ACTIVITY_BUSY');
});

test('payment overflow rolls back time, accrued rights and all other actors',()=>{
 const s=enable(createMinuteGame({profile:'basic',place:'work',minute:1439,walking:true,population:true}),2);
 s.moneyCents=maxMoneyCents;
 const a=start(s,'work',{duration:1}),before=JSON.stringify(a);
 reject(a,{type:'advance',minutes:1},'MONEY_OVERFLOW');
 assert.equal(JSON.stringify(a),before);
});

test('monthly saves preserve rights through compact conversion and hybrid reload',()=>{
 const base=createMinuteGame({profile:'basic',walking:true,population:true});
 const social=run(run(base,{type:'neighborhood.enable'}).state,{type:'npcSocial.configure',enabled:true}).state;
 const s=enable(social),p=createCompactAgendaPool(minuteDurations),actor=npcActor(s,'m');
 const record=compactRoutineResident('m',actor,p,minuteActivities);
 assert.deepEqual(record.monthlyPayroll,actor.monthlyPayroll);
 assert.notEqual(record.monthlyPayroll,actor.monthlyPayroll);
 const l=createHybridPlayerTransactionLab(s);
 l.applyDetailPlan({minute:0,lod0:['p'],lod1:[],lod2:[],lod3:activePopulationIds(s.population),lod4:[]});
 assert.equal(l.view('m').lod,3);
 assert.deepEqual(l.snapshot(),s);
 assert.deepEqual(loadHybridPlayerTransactionLab(l.saveCanonical()).snapshot(),s);
});

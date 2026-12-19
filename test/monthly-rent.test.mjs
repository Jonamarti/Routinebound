import test from 'node:test';
import assert from 'node:assert/strict';
import {createMonthlyRent,advanceMonthlyRent,planMonthlyRentPayment,validateMonthlyRent} from '../web/domain/monthly-rent.mjs';
import {createPlayableMinuteGame} from '../web/application/playable-minute-game.mjs';
import {executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {createHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';
const m=(month,day=1)=>(Date.UTC(2030,month-1,day)-Date.UTC(2030,0,1))/60000;
const rent=(options={})=>createMonthlyRent({contractId:'contract-1',unitId:'fixture-unit-1',tenantId:'p',
 ownerId:'abstract-owner-1',minute:120,dueDay:1,rentCents:'1000',...options});
const pay=(s,options={})=>planMonthlyRentPayment(s,{paymentId:'tx-1',minute:s.throughMinute,dueMinute:m(2),
 tenantId:'p',ownerId:'abstract-owner-1',amountCents:'600',tenantCents:'700',ownerCents:'99',...options});
test('prospective calendar does not create past debt; due day 31 clamps to the month',()=>{
 const s=rent({minute:m(1,31),dueDay:31}),feb=m(2,28),mar=m(3,31);
 assert.deepEqual(advanceMonthlyRent(s,feb-1).obligations,[]);
 const end=advanceMonthlyRent(s,mar);
 assert.deepEqual(end.obligations.map(x=>x.dueMinute),[feb,mar]);
 assert.deepEqual(end,advanceMonthlyRent(advanceMonthlyRent(s,feb),mar));
 assert.equal(advanceMonthlyRent(end,mar),end);
});
test('crossing multiple dates creates debts without touching a wallet or enforcing eviction',()=>{
 const end=advanceMonthlyRent(rent(),m(4));
 assert.deepEqual(end.obligations.map(r=>r.outstandingCents),['1000','1000','1000']);
 assert.equal(Object.hasOwn(end,'evicted'),false);
});
test('partial payment moves exact cents to the specified owner and leaves debt separate',()=>{
 const s=advanceMonthlyRent(rent(),m(2)), r=pay(s);
 assert.deepEqual([r.status,r.tenantCents,r.ownerCents,r.state.obligations[0].outstandingCents],['paid','100','699','400']);
 assert.deepEqual(r.receipt,{paymentId:'tx-1',minute:m(2),dueMinute:m(2),amountCents:'600',
  contractId:'contract-1',unitId:'fixture-unit-1',tenantId:'p',ownerId:'abstract-owner-1'});
 assert.equal(s.obligations[0].outstandingCents,'1000');
});
test('restore and replay do not double debit, while later regularization is explicit',()=>{
 const first=pay(advanceMonthlyRent(rent(),m(2)));
 const restored=advanceMonthlyRent(JSON.parse(JSON.stringify(first.state)),m(3));
 const again=pay(restored,{minute:m(2),tenantCents:'100',ownerCents:'699'});
 assert.deepEqual([again.status,again.tenantCents,again.ownerCents],['already_paid','100','699']);
 assert.throws(()=>pay(restored,{minute:m(2),amountCents:'500'}),{code:'RENT_PAYMENT_ID_CONFLICT'});
 const settled=pay(restored,{paymentId:'tx-2',amountCents:'400',tenantCents:'400',ownerCents:'699'});
 assert.deepEqual(settled.state.obligations.map(x=>x.outstandingCents),['0','1000']);
});
test('insufficient funds, excess payment and owner overflow never mutate either account or debt',()=>{
 const s=advanceMonthlyRent(rent(),m(2)),before=structuredClone(s);
 const poor=pay(s,{tenantCents:'-1'});
 assert.equal(poor.state,s);assert.equal(poor.status,'insufficient_funds');assert.equal(poor.tenantCents,'-1');
 assert.equal(pay(s,{amountCents:'1001'}).status,'exceeds_outstanding');
 assert.throws(()=>pay(s,{ownerCents:maxMoneyCents}),{code:'MONEY_OVERFLOW'});
 assert.throws(()=>pay(s,{ownerId:'another'}),{code:'INVALID_RENT_PAYMENT'});
 assert.deepEqual(s,before);
});
test('malformed saves cannot omit owed periods or invent settled money',()=>{
 const s=advanceMonthlyRent(rent(),m(3));
 assert.throws(()=>validateMonthlyRent({...s,obligations:s.obligations.slice(0,1)}),{code:'RENT_MISSING_OBLIGATION'});
 assert.throws(()=>validateMonthlyRent({...s,obligations:[{...s.obligations[0],outstandingCents:'0'},s.obligations[1]]}),
  {code:'RENT_DEBT_CONSERVATION'});
});
test('regular granular and hybrid play retain old housing debit exactly once at the monthly payroll boundary',()=>{
 const week=Array.from({length:7},()=>Array(24).fill('sleep'));
 const seed=createPlayableMinuteGame({profile:'basic',walking:true,food:true,population:true,minute:m(2)-30,week});
 for(const actor of Object.values(seed.population.actors))actor.week=structuredClone(week);
 const configured=executeMinuteCommand(seed,{type:'npcSocial.configure',enabled:true});
 assert.ok(configured.ok,configured.code); const start=configured.state;
 const l=createHybridPlayerTransactionLab(start,{leanOwnedProjection:true,cacheOwnedValidation:true});
 const ids=Object.keys(start.population.actors);
 l.applyDetailPlan({minute:start.timeline.minute,lod0:['p'],lod1:[],lod2:[],lod3:ids,lod4:[]});
 const cmd={type:'routine.advance',minutes:30};
 const g=executeMinuteCommand(start,cmd),h=l.execute(cmd);
 assert.ok(g.ok,g.code);assert.ok(h.ok,h.code);
 assert.equal(g.state.timeline.minute,m(2));
 assert.deepEqual(l.snapshot(),g.state);
 assert.equal(g.receipts.filter(r=>r.reason==='daily.housing').length,1);
 assert.equal(g.state.moneyCents,'43800');
 assert.equal(Object.hasOwn(g.state,'monthlyRent'),false);
});

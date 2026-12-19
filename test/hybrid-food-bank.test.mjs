import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor} from '../web/application/minute-population.mjs';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createFoodBank} from '../web/domain/food-bank.mjs';

const options={deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,cacheOwnedValidation:true};
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const exec=(l,c)=>{const r=l.execute(c);assert(r.ok,r.code+': '+r.error);return r;};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const move=(l,minutes)=>exec(l,{type:'routine.advance',minutes});
function fixture({minute=465,atBank=false,lastPackage=false,poor=true}={}){
 let s=createMinuteGame({profile:'basic',walking:true,food:true,population:true,minute,place:atBank?'food-bank':'home',week:weekOf(atBank?'rest':'sleep')});
 s=run(s,{type:'neighborhood.enable'}).state;
 for(const [id,n] of Object.entries(s.population.actors)){
  n.week=weekOf(id==='m'?'rest':'sleep');
  n.moneyCents=id==='m'&&poor?'0':'45000';
  if(atBank&&id==='m'){n.place='food-bank';n.mobility.position={node:'food-bank'};}
 }
 if(atBank)s.moneyCents='0';
 s=run(s,{type:'npcFood.enable'}).state;
 s=run(s,{type:'payroll.monthly.enable'}).state;
 s=run(s,{type:'foodBank.enable'}).state;
 if(lastPackage)s.foodBank=createFoodBank({minute,rules:{capacityPerProduct:4,dailyDonationPortions:4}}).bank;
 s=run(s,{type:'npcSocial.configure',enabled:true}).state;
 validateMinuteGame(s);return s;
}
function plan(l,lod){
 const s=l.snapshot(),ids=activePopulationIds(s.population);
 return l.applyDetailPlan({minute:s.timeline.minute,lod0:['p'],lod1:lod===1?ids:[],lod2:lod===2?ids:[],lod3:lod===3?ids:[],lod4:[]});
}
function facts(s){
 const actor=a=>({timeline:a.timeline,place:a.place,mobility:a.mobility,cash:a.moneyCents,needs:a.needs,payroll:a.monthlyPayroll,food:a.npcFood});
 return {bank:s.foodBank,player:{...actor(s),food:s.food},
  npcs:Object.fromEntries(activePopulationIds(s.population).map(id=>[id,actor(npcActor(s,id))]))};
}
function compare(l,s){assert.deepEqual(facts(l.snapshot()),facts(s));}
function resume(l){
 const raw=l.saveCanonical(),s=l.snapshot();
 assert.deepEqual(loadMinuteGame(raw),s);
 const next=loadHybridPlayerTransactionLab(raw,options);assert.deepEqual(next.snapshot(),s);return next;
}

test('hybrid NPC bank visits match granular across arbitrary chunks, LOD changes and mid-collection reentry',()=>{
 const s=fixture(),l=createHybridPlayerTransactionLab(s,options);
 plan(l,3);assert.equal(l.view('m').lod,3);
 let expected=auto(s,15).state;
 move(l,15);compare(l,expected);
 assert.equal(l.view('m').record.activity.destination,'food-bank');
 expected=auto(expected,11).state;
 move(l,11);compare(l,expected);
 assert.equal(l.view('m').record.activity.id,'aid.collect');
 plan(l,1);assert.equal(l.view('m').actor.timeline.activity.id,'aid.collect');
 expected=auto(expected,10).state;
 move(l,10);compare(l,expected);
 assert.equal(l.snapshot().foodBank.totalVisits,0);
 const restored=resume(l);plan(restored,3);plan(l,2);
 const canonical=auto(expected,10),r=move(l,10),again=move(restored,10);
 compare(l,canonical.state);compare(restored,canonical.state);
 assert.deepEqual(r.aidReceipts,canonical.aidReceipts);assert.deepEqual(again.aidReceipts,canonical.aidReceipts);
 assert.equal(l.snapshot().foodBank.given.rice,4);
 assert.equal(l.view('m').record.npcFood.reserve,4);
 assert.equal(r.populationAdvance.reports.m.activityMinutes['aid.collect'],10);
});

test('one shared last package arbitrates player and NPC at the same instant without exposing NPC aid history',()=>{
 const s=fixture({atBank:true,lastPackage:true}),l=createHybridPlayerTransactionLab(s,options);
 plan(l,3);
 let expected=auto(s,15).state;move(l,15);compare(l,expected);
 assert.equal(npcActor(expected,'m').timeline.activity.id,'aid.collect');
 if(expected.timeline.activity){
  expected=run(expected,{type:'activity.cancel'}).state;exec(l,{type:'activity.cancel'});
 }
 expected=run(expected,{type:'foodBank.collect'}).state;exec(l,{type:'foodBank.collect'});
 const g=auto(expected,60),h=l.executeObserved({type:'routine.advance',minutes:60});
 assert(h.ok,h.code);compare(l,g.state);
 assert.equal(h.elapsed,20);assert.equal(g.state.foodBank.totalVisits,1);
 assert.equal(npcActor(g.state,'m').npcFood.donated,4);
 assert.equal(g.state.food.aidReceived,undefined);
 assert.deepEqual(h.aidReceipts,g.aidReceipts.filter(r=>r.target==='p'));
 assert.equal(h.aidReceipts[0].code,'AID_STOCK');
 assert(!Object.hasOwn(h.observation.player,'foodBank'));
 assert.equal(h.observation.aid.lastVisit,null);
 assert.deepEqual(h.observation.aid.stock,{rice:0,vegetables:0});
 assert(!Object.hasOwn(h.observation.aid,'lastVisitByActor'));
 assert.equal(h.state,undefined);assert.equal(h.populationAdvance,undefined);
});

test('failed hybrid collection rolls back the whole bank, NPC reserve and spatial owner',()=>{
 const s=fixture(),l=createHybridPlayerTransactionLab(s,options);plan(l,3);
 move(l,36);const before=l.snapshot(),representations=l.inspectRepresentations(),social=l.socialView();
 assert.equal(before.timeline.minute,501);assert.equal(before.foodBank.totalVisits,0);
 assert.throws(()=>l.execute({type:'routine.advance',minutes:10},{failBeforeCommit:true}),/HYBRID_TEST_PRECOMMIT_FAILURE/);
 assert.deepEqual(l.snapshot(),before);assert.deepEqual(l.inspectRepresentations(),representations);
 assert.deepEqual(l.socialView(),social);
 const expected=auto(before,10);
 move(l,10);compare(l,expected.state);
 assert.equal(l.snapshot().foodBank.totalVisits,1);
});

test('midnight replenishment uses the owner clock once with compact sleepers and canonical reentry',()=>{
 const s=fixture({minute:1410,poor:false}),l=createHybridPlayerTransactionLab(s,options);plan(l,3);
 let expected=auto(s,15).state;move(l,15);compare(l,expected);
 const restored=resume(l);plan(restored,3);
 const g=auto(expected,15),r=move(l,15),r2=move(restored,15);
 compare(l,g.state);compare(restored,g.state);
 assert.equal(g.state.foodBank.throughMinute,1440);
 assert.equal(g.state.foodBank.supplied.rice,120);
 assert.deepEqual(r.aidReceipts,g.aidReceipts);assert.deepEqual(r2.aidReceipts,g.aidReceipts);
 assert.equal(r.aidReceipts.filter(x=>x.reason==='aid.donation').length,2);
});

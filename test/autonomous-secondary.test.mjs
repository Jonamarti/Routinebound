import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {npcActor} from '../web/application/minute-population.mjs';
import {planMinuteFood,preparedPortions,createMinuteFood,validateMinuteFood} from '../web/domain/minute-food.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const hydration=(s,enabled=true)=>run(s,{type:'hydration.configure',enabled}).state;
const initiative=(s,enabled=true,duringActivities)=>run(s,{type:'initiative.configure',enabled,...(duringActivities===undefined?{}:{duringActivities})}).state;
const respond=(s,accept)=>run(s,{type:'initiative.respond',accept});
const pending=s=>s.initiative?.pending;
const shift=(duration=480,options={})=>{
 const s=createMinuteGame({profile:'learning',walking:true,population:true,place:'work',minute:540,week:weekOf('work'),...options});
 const m=s.population.actors.m;
 m.place='work';m.mobility.position={node:'work'};m.week=weekOf('work');
 return start(s,'work',{duration});
};
test('compatible hydration is an explicit world option, with no free effects on configuration or reload',()=>{
 const s=shift(),before=structuredClone(s),enabled=hydration(s);
 assert.equal(s.automaticHydration,undefined);assert.equal(enabled.automaticHydration,true);
 assert.deepEqual(enabled.timeline,s.timeline);assert.deepEqual(enabled.population,s.population);
 assert.deepEqual(enabled.needs,s.needs);assert.deepEqual(enabled.relationships,s.relationships);
 assert.deepEqual(loadMinuteGame(JSON.stringify(enabled)),enabled);
 assert.equal(hydration(enabled,false).automaticHydration,false);
 reject(s,{type:'hydration.configure',enabled:'yes'},'INVALID_HYDRATION_POLICY');
 assert.deepEqual(s,before);
 const invalid=structuredClone(enabled);invalid.automaticHydration='yes';
 assert.throws(()=>loadMinuteGame(JSON.stringify(invalid)));
 const nested=structuredClone(enabled);nested.population.actors.m.automaticHydration=true;
 assert.throws(()=>loadMinuteGame(JSON.stringify(nested)));
});
test('automatic drink is selected at the exact urgent threshold crossing and has the same effect as manual water',()=>{
 const s=createMinuteGame({profile:'basic',place:'work'});s.needs.hydration=30*6000;
 const a=hydration(start(s,'work',{duration:480})),r=advance(a,1);
 assert.equal(r.automaticWaterMinutes,undefined);assert.equal(r.state.needs.hydration,30*6000-250);
 const b=advance(loadMinuteGame(JSON.stringify(r.state)),1);
 assert.equal(b.automaticWaterMinutes,1);assert.deepEqual(b.secondaryMinutes,{water:1});
 assert.equal(b.state.needs.hydration,80*6000-500);
 const manual=advance(run(r.state,{type:'secondary.start',id:'water'}).state,1);
 assert.deepEqual(b.state,manual.state);assert.deepEqual(b.receipts,manual.receipts);
 assert.equal(manual.automaticWaterMinutes,undefined);
 assert.equal(b.elapsed,1);assert.equal(b.paid,1);assert.equal(b.practice,1);
 assert.equal(b.state.timeline.activity.secondary,undefined);
});
test('a full shift with urgent hydration retains 480 minutes, 480 practice and 72 euros for both actors',t=>{
 const s=shift();s.needs.hydration=20*6000;s.population.actors.m.needs.hydration=20*6000;
 const a=hydration(s),r=advance(a,480),baseline=advance(s,480);
 assert.equal(r.elapsed,480);assert.equal(r.paid,480);assert.equal(r.practice,480);
 assert.deepEqual(r.receipts,baseline.receipts);assert.equal(r.state.moneyCents,'52200');
 assert.equal(r.npcReports.m.paid,480);assert.equal(npcActor(r.state,'m').moneyCents,'52200');
 assert.equal(r.automaticWaterMinutes,1);assert.equal(r.npcReports.m.automaticWaterMinutes,1);
 assert.equal(r.state.needs.hydration,50*6000);
 assert.equal(npcActor(r.state,'m').needs.hydration,50*6000);
 assert.equal(r.state.timeline.activity,null);
 t.diagnostic(JSON.stringify({paid:r.paid,practice:r.practice,playerDrinks:r.automaticWaterMinutes,npcDrinks:r.npcReports.m.automaticWaterMinutes,playerWageCents:7200,hydration:r.state.needs.hydration/6000}));
});
test('automatic hydration does not run during sleep, travel, or a manually reserved drink',()=>{
 for(const id of ['sleep','travel']){
  const s=createMinuteGame({profile:'basic',walking:true});s.needs.hydration=10*6000;
  const a=hydration(start(s,id,id==='travel'?{destination:'work'}:{duration:10}));
  const r=advance(a,5);
  assert.equal(r.automaticWaterMinutes,undefined);assert.equal(r.secondaryMinutes,undefined);
  assert.equal(r.state.needs.hydration,10*6000-1250);
 }
 const s=createMinuteGame({profile:'basic'});s.needs.hydration=20*6000;
 const a=hydration(start(s,'rest',{duration:10}));
 const r=advance(run(a,{type:'secondary.start',id:'water'}).state,1);
 assert.equal(r.automaticWaterMinutes,undefined);assert.deepEqual(r.secondaryMinutes,{water:1});
 assert.equal(r.state.needs.hydration,70*6000-250);
});
test('automatic drinking during a batch of cooking preserves inventory, duration, and receipts',()=>{
 const s=createMinuteGame({profile:'basic',food:true});s.needs.hydration=20*6000;
 s.food=planMinuteFood(s.food,'domestic.buy',{quantities:{rice:14,vegetables:14}},0,'work',s.moneyCents).food;
 s.food=planMinuteFood(s.food,'domestic.store',{},0,'home',s.moneyCents).food;
 const a=start(s,'domestic.cook',{quantity:14});
 const baseline=advance(a,150),r=advance(hydration(a),150);
 assert.equal(r.elapsed,150);assert.equal(r.automaticWaterMinutes,1);
 assert.deepEqual(r.activityMinutes,{'domestic.cook':150});
 assert.deepEqual(r.state.food,baseline.state.food);assert.deepEqual(r.foodMovements,baseline.foodMovements);
 assert.deepEqual(r.receipts,baseline.receipts);assert.equal(preparedPortions(r.state.food),14);
 assert.ok(validateMinuteFood(r.state.food,150));
});
test('an automatic drink is not committed when the final cooking minute cannot execute',()=>{
 const s=createMinuteGame({profile:'basic',food:true});
 s.food=planMinuteFood(s.food,'domestic.buy',{quantities:{rice:1,vegetables:1}},0,'work',s.moneyCents).food;
 s.food=planMinuteFood(s.food,'domestic.store',{},0,'home',s.moneyCents).food;
 const a=start(s,'domestic.cook',{quantity:1}),part=advance(a,32).state;
 // Valid inventory snapshot with ingredients unavailable at completion.
 part.food=createMinuteFood(32);part.needs.hydration=20*6000;
 const enabled=hydration(part),r=advance(enabled,1);
 assert.equal(r.code,'FOOD_STOCK');assert.equal(r.elapsed,0);
 assert.equal(r.automaticWaterMinutes,undefined);assert.equal(r.secondaryMinutes,undefined);
 assert.deepEqual(r.state,enabled);
});
test('background invitations require separate permission, and preserve the ordinary default',()=>{
 const s=shift(60),old=initiative(s);
 const plain=advance(old,15);
 assert.equal(plain.elapsed,15);assert.equal(pending(plain.state),null);
 assert.equal(old.initiative.duringActivities,undefined);
 reject(s,{type:'initiative.configure',enabled:true,duringActivities:'yes'},'INVALID_INITIATIVE');
 const configured=initiative(old,true,true),r=advance(configured,60);
 assert.equal(r.code,'INVITATION_PENDING');assert.equal(r.elapsed,15);
 assert.deepEqual(pending(r.state),{npcId:'m',minute:555,duration:10,place:'work',mode:'secondary'});
 assert.equal(r.paid,15);assert.equal(r.npcReports.m.paid,15);
 assert.equal(r.state.timeline.activity.id,'work');assert.equal(r.state.timeline.activity.end,600);
 assert.equal(r.state.encounters,undefined);assert.deepEqual(r.state.relationships,s.relationships);
 const toggled=initiative(initiative(configured,false),true);
 assert.equal(toggled.initiative.duringActivities,true);
});
test('accepting a saved background offer does not restart the shift and pays every minute',t=>{
 const s=hydration(initiative(shift(),true,true)),offer=advance(s,480);
 const saved=loadMinuteGame(JSON.stringify(offer.state)),accepted=respond(saved,true);
 assert.equal(accepted.elapsed,0);assert.equal(accepted.state.timeline.activity.id,'work');
 assert.equal(accepted.state.timeline.activity.start,540);assert.equal(accepted.state.timeline.activity.end,1020);
 assert.deepEqual(accepted.state.timeline.activity.secondary,{id:'conversation',start:555,end:565});
 assert.equal(accepted.state.encounters.active.mode,'secondary');
 assert.deepEqual(accepted.state.relationships,s.relationships);
 const r=advance(accepted.state,465);
 assert.equal(offer.paid+r.paid,480);assert.equal(offer.practice+r.practice,475);
 assert.equal(r.secondaryPractice,5);assert.equal(r.secondaryMinutes.conversation,10);
 assert.equal(r.state.moneyCents,'52200');assert.equal(r.state.encounters.history.m.minutes,10);
 assert.equal(offer.npcReports.m.paid+r.npcReports.m.paid,480);
 assert.equal(r.npcReports.m.secondaryPractice,5);
 t.diagnostic(JSON.stringify({elapsed:offer.elapsed+r.elapsed,paid:offer.paid+r.paid,primaryPractice:offer.practice+r.practice,socialPractice:r.secondaryPractice,conversation:r.secondaryMinutes.conversation,wageCents:7200}));
});
test('declining a background invitation preserves activity, pay, contact history and all actor states',()=>{
 const s=initiative(shift(60),true,true),offer=advance(s,60);
 const paused=advance(offer.state,45);
 assert.equal(paused.elapsed,0);assert.equal(paused.code,'INVITATION_PENDING');
 reject(offer.state,{type:'hydration.configure',enabled:true},'INVITATION_PENDING');
 const refused=respond(offer.state,false).state;
 assert.equal(refused.timeline.minute,555);assert.equal(pending(refused),null);
 assert.deepEqual(refused.timeline,offer.state.timeline);
 assert.deepEqual(refused.population,offer.state.population);
 assert.deepEqual(refused.relationships,offer.state.relationships);
 const end=advance(refused,45),base=advance(shift(60),60);
 const {initiative:policy,...world}=end.state;
 assert.deepEqual(world,base.state);
 assert.deepEqual(policy.lastOffered,{m:555});assert.equal(end.paid+offer.paid,60);
 assert.deepEqual([...offer.receipts,...end.receipts],base.receipts);
});
test('short compatible interval offers five minutes; remote or incompatible actors cannot propose',()=>{
 const s=initiative(shift(21),true,true),r=advance(s,21);
 assert.equal(pending(r.state).duration,5);assert.equal(pending(r.state).mode,'secondary');
 const talk=respond(r.state,true).state,end=advance(talk,6);
 assert.equal(end.state.timeline.minute,561);assert.equal(end.state.encounters.history.m.minutes,5);
 assert.equal(end.paid+r.paid,21);assert.equal(end.state.timeline.activity,null);
 const short=advance(initiative(shift(19),true,true),19);
 assert.equal(short.elapsed,19);assert.equal(pending(short.state),null);
 const remote=shift(60);remote.population.actors.m.place='home';remote.population.actors.m.mobility.position={node:'home'};
 remote.population.actors.m.week=weekOf('rest');
 assert.equal(pending(advance(initiative(remote,true,true),15).state),null);
});
test('hydration waits while the secondary conversation occupies the slot, then resumes at the first free minute',()=>{
 const s=hydration(initiative(shift(60),true,true)),offer=advance(s,15),accepted=respond(offer.state,true).state;
 accepted.needs.hydration=29*6000;accepted.population.actors.m.needs.hydration=29*6000;
 const during=advance(accepted,10);
 assert.equal(during.automaticWaterMinutes,undefined);assert.equal(during.npcReports.m.automaticWaterMinutes,undefined);
 assert.equal(during.secondaryMinutes.conversation,10);assert.equal(during.state.needs.hydration,29*6000-2500);
 const after=advance(during.state,1);
 assert.equal(after.automaticWaterMinutes,1);assert.equal(after.npcReports.m.automaticWaterMinutes,1);
 assert.equal(after.state.needs.hydration,79*6000-2750);assert.equal(after.paid,1);
});
test('forged pending mode, expired primary margin, or revoked permission is rejected on load',()=>{
 const s=advance(initiative(shift(60),true,true),15).state;
 for(const mutate of [
  x=>delete x.initiative.pending.mode,
  x=>x.initiative.pending.mode='invented',
  x=>x.initiative.duringActivities=false,
  x=>x.timeline.activity.end=557,
  x=>x.population.actors.m.activity.end=557,
  x=>x.initiative.pending.duration=15,
  x=>x.initiative.pending.npcId='f'
 ]){
  const copy=structuredClone(s);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 assert.deepEqual(loadMinuteGame(JSON.stringify(s)),s);
});
test('minute reloads and aligned world slices produce identical hydration, invitation, consent and pay',()=>{
 const s=shift(60);s.needs.hydration=20*6000;s.population.actors.m.needs.hydration=20*6000;
 const a=hydration(initiative(s,true,true)),wholeOffer=advance(a,60);
 let current=a,drinks=0,npcDrinks=0,receipts=[],paid=0;
 while(!pending(current)){
  const r=advance(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  drinks+=r.automaticWaterMinutes??0;npcDrinks+=r.npcReports.m.automaticWaterMinutes??0;receipts.push(...r.receipts);paid+=r.paid;
 }
 assert.deepEqual(current,wholeOffer.state);assert.equal(drinks,wholeOffer.automaticWaterMinutes);assert.equal(npcDrinks,wholeOffer.npcReports.m.automaticWaterMinutes);
 const accepted=respond(current,true).state,whole=advance(accepted,45);
 current=accepted;let primary=0,social=0,talk=0;
 for(let i=0;i<45;i++){
  const r=advance(current,1);current=loadMinuteGame(JSON.stringify(r.state));
  primary+=r.practice;social+=r.secondaryPractice??0;talk+=r.secondaryMinutes?.conversation??0;paid+=r.paid;receipts.push(...r.receipts);
 }
 assert.deepEqual(current,whole.state);assert.equal(primary,whole.practice);assert.equal(social,whole.secondaryPractice);assert.equal(talk,10);
 assert.equal(paid,60);assert.deepEqual(receipts,[...wholeOffer.receipts,...whole.receipts]);
});

test('weekly enabled autocare and refused simultaneous offers preserve the same actual world as autocare alone',t=>{
 const initial=hydration(createMinuteGame({profile:'learning',walking:true,population:true,food:true}));
 const baseline=auto(initial,10080);
 let current=initiative(initial,true,true),left=10080,paid=0,drinks=0,npcDrinks=0,offers=[],receipts=[],moves=[];
 while(left>0){
  const r=auto(current,left);assert.ok(r.elapsed>0,r.code);
  left-=r.elapsed;paid+=r.paid;drinks+=r.automaticWaterMinutes??0;
  npcDrinks+=Object.values(r.npcReports).reduce((n,p)=>n+(p.automaticWaterMinutes??0),0);
  receipts.push(...r.receipts);moves.push(...r.foodMovements);
  current=loadMinuteGame(JSON.stringify(r.state));
  if(pending(current)){offers.push({...pending(current)});current=respond(current,false).state;}
 }
 const {initiative:policy,...world}=current;
 assert.deepEqual(world,baseline.state);assert.equal(paid,baseline.paid);assert.equal(paid,1800);
 assert.equal(drinks,baseline.automaticWaterMinutes??0);
 assert.deepEqual(receipts,baseline.receipts);assert.deepEqual(moves,baseline.foodMovements);
 assert.ok(validateMinuteFood(current.food,current.timeline.minute));
 // An ordinary week can satisfy hydration through meals and standalone care.
 // Do not require unnecessary secondary drinks; compare the exact count.
 assert.equal(npcDrinks,Object.values(baseline.npcReports).reduce((n,p)=>n+(p.automaticWaterMinutes??0),0));
 assert.ok(offers.length<=14);
 t.diagnostic(JSON.stringify({paid,drinks,npcDrinks,offers:offers.length,secondaryOffers:offers.filter(o=>o.mode==='secondary').length,eaten:current.food.eaten,balance:current.moneyCents,health:current.needs.health/6000}));
});

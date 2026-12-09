import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteFood,validateMinuteFood,advanceMinuteFood,planMinuteFood,foodQuantity,preparedPortions,foodDuration,foodRules,configureMinuteFood,forecastMinuteFood,preparedPortionsAt,quoteMinuteFoodCompletion} from '../web/domain/minute-food.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {clockParts} from '../web/domain/clock.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
const start=(s,id,params={})=>run(s,{type:'activity.start',id,...params}).state;
function age(d,from,to){for(let m=from;m<to;m++)d=advanceMinuteFood(d,m,m+1);return d;}
function prepared(quantity=14){
 let d=createMinuteFood(0);
 d=planMinuteFood(d,'domestic.buy',{quantities:{rice:quantity,vegetables:quantity}},0,'work','45000').food;
 d=planMinuteFood(d,'domestic.store',{},0,'home','45000').food;
 return planMinuteFood(d,'domestic.cook',{quantity},0,'home','45000').food;
}
test('new inventory has shop supply but no free household food',()=>{
 const d=createMinuteFood(0);
 assert.equal(foodQuantity(d,'shop','rice'),24);assert.equal(foodQuantity(d,'shop','vegetables'),16);
 assert.equal(preparedPortions(d),0);assert.equal(foodQuantity(d,'bag'),0);assert.equal(foodQuantity(d,'pantry'),0);
 assert.equal(foodDuration('domestic.cook',{quantity:14}),150);
 assert.ok(validateMinuteFood(d,0));
});
test('batch transforms purchased ingredients into refrigerated and frozen portions',()=>{
 const d=prepared();
 assert.equal(d.cooked,14);assert.equal(d.bought.rice,14);assert.equal(d.bought.vegetables,14);
 assert.equal(d.weekSpentCents,'3080');assert.equal(foodQuantity(d,'pantry'),0);
 assert.equal(foodQuantity(d,'fridge'),8);assert.equal(foodQuantity(d,'freezer'),6);
 assert.equal(d.lots.find(l=>l.container==='fridge').expires,5760);
 assert.equal(d.lots.find(l=>l.container==='freezer').expires,43200);
 const meal=planMinuteFood(d,'eat',{},0,'home','0');
 assert.equal(meal.costCents,'0');assert.equal(meal.food.eaten,1);
 assert.equal(foodQuantity(meal.food,'fridge'),7);
 assert.equal(foodQuantity(meal.food,'freezer'),6);
 assert.equal(preparedPortions(d),14);
});
test('expiration preserves production dates and accounts for waste',()=>{
 const d=prepared(),at4=age(d,0,5760);
 assert.equal(foodQuantity(at4,'fridge'),0);assert.equal(foodQuantity(at4,'freezer'),6);
 assert.equal(at4.homeWaste.meal,8);assert.equal(at4.cooked,14);
 const later=age(at4,5760,43200);
 assert.equal(preparedPortions(later),0);assert.equal(later.homeWaste.meal,14);
 assert.ok(validateMinuteFood(later,43200));
});
test('buy and storage preserve ingredient age',()=>{
 let d=createMinuteFood(0);d=age(d,0,60);
 d=planMinuteFood(d,'domestic.buy',{quantities:{rice:2,vegetables:2}},60,'work','1000').food;
 d=age(d,60,90);d=planMinuteFood(d,'domestic.store',{},90,'home','1000').food;
 const veg=d.lots.find(l=>l.container==='pantry'&&l.product==='vegetables');
 assert.equal(veg.created,0);assert.equal(veg.expires,4320);
 d=age(d,90,4320);assert.equal(foodQuantity(d,'pantry','vegetables'),0);
 assert.equal(d.homeWaste.vegetables,2);
});
test('invalid quantities, location, budget and insufficient stock cannot mutate inventory',()=>{
 const d=createMinuteFood(0),before=structuredClone(d);
 for(const [id,params,place,money] of [
  ['domestic.buy',{quantities:{rice:14,vegetables:14}},'work','3000'],
  ['domestic.buy',{quantities:{rice:-1,vegetables:1}},'work','45000'],
  ['domestic.buy',{quantities:{rice:1,vegetables:1}},'home','45000'],
  ['domestic.store',{},'home','45000'],
  ['domestic.cook',{quantity:14},'home','45000'],
  ['eat',{},'home','45000']
 ])assert.throws(()=>planMinuteFood(d,id,params,0,place,money));
 assert.deepEqual(d,before);
 const budget=configureMinuteFood(d,{mode:'manual',target:14,budgetCents:'100'},0);
 assert.throws(()=>planMinuteFood(budget,'domestic.buy',{quantities:{rice:1,vegetables:1}},0,'work','45000'),{code:'FOOD_BUDGET_LIMIT'});
});
test('weekly budget reset preserves lifetime inventory accounting',()=>{
 const d=prepared(),next=age(d,0,8640);
 assert.equal(next.weekIndex,1);assert.equal(next.weekSpentCents,'0');
 assert.equal(next.bought.rice,14);assert.equal(next.cooked,14);
 assert.equal(foodQuantity(next,'shop','rice'),24);
 assert.ok(validateMinuteFood(next,8640));
});
test('automatic isolated batch purchases transports stores and cooks once',()=>{
 const s=createMinuteGame({profile:'basic',week:weekOf('rest'),food:true});
 const r=auto(s,235);
 assert.equal(r.state.timeline.minute,235);assert.equal(r.state.place,'home');
 assert.deepEqual(r.activityMinutes,{travel:60,'domestic.buy':20,'domestic.store':5,'domestic.cook':150});
 assert.equal(r.state.food.cooked,14);assert.equal(preparedPortions(r.state.food),14);
 assert.equal(r.state.moneyCents,'41920');
 assert.equal(r.receipts.filter(e=>e.reason==='inventory.purchase').length,1);
 assert.deepEqual(r.foodMovements.map(m=>[m.id,m.quantity,m.costCents]),[['domestic.buy',28,'3080'],['domestic.store',28,'0'],['domestic.cook',14,'0']]);
 assert.equal(s.food.cooked,0);assert.equal(s.moneyCents,'45000');
});
test('buy completion and cancellation are atomic and reload does not duplicate purchases',()=>{
 let s=createMinuteGame({profile:'basic',place:'work',food:true});
 s=start(s,'domestic.buy',{quantities:{rice:14,vegetables:14}});
 const a=run(s,{type:'advance',minutes:10});
 assert.equal(a.state.moneyCents,'45000');assert.equal(foodQuantity(a.state.food,'bag'),0);
 const cancel=run(a.state,{type:'activity.cancel'});
 assert.equal(cancel.state.moneyCents,'45000');assert.equal(foodQuantity(cancel.state.food,'bag'),0);
 const b=run(loadMinuteGame(JSON.stringify(a.state)),{type:'advance',minutes:10});
 assert.equal(b.state.moneyCents,'41920');assert.equal(foodQuantity(b.state.food,'bag'),28);
 assert.equal(b.foodMovements.length,1);
 assert.equal(executeMinuteCommand(b.state,{type:'advance',minutes:1}).ok,false);
});
test('prepared meals do not charge again and cancellation does not consume stock',()=>{
 let s=createMinuteGame({profile:'basic',food:true});
 s.food=prepared();s.moneyCents='41920';
 const active=start(s,'eat');
 const a=run(active,{type:'advance',minutes:10});
 assert.equal(a.state.food.eaten,0);assert.equal(a.state.moneyCents,'41920');
 assert.equal(run(a.state,{type:'activity.cancel'}).state.food.eaten,0);
 const b=run(loadMinuteGame(JSON.stringify(a.state)),{type:'advance',minutes:15});
 assert.equal(b.state.food.eaten,1);assert.equal(b.state.moneyCents,'41920');
 assert.equal(b.receipts.length,0);assert.equal(b.foodMovements[0].costCents,'0');
});
test('empty food inventory never falls back to paid abstract meals',()=>{
 const s=createMinuteGame({profile:'basic',food:true,week:weekOf('eat')});
 s.food=configureMinuteFood(s.food,{mode:'manual',target:14,budgetCents:'4400'},0);
 assert.equal(executeMinuteCommand(s,{type:'activity.start',id:'eat'}).code,'FOOD_STOCK');
 const a=auto(s,60);
 assert.deepEqual(a.activityMinutes,{rest:60});assert.equal(a.state.moneyCents,'45000');
 assert.equal(a.state.food.eaten,0);
});
test('small budget produces a smaller real batch',()=>{
 const s=createMinuteGame({profile:'basic',food:true,week:weekOf('rest')});
 s.food=configureMinuteFood(s.food,{mode:'automatic',target:14,budgetCents:'440'},0);
 const a=auto(s,127);
 assert.equal(a.state.food.cooked,2);assert.equal(a.state.food.weekSpentCents,'440');
 assert.equal(a.state.moneyCents,'44560');assert.equal(preparedPortions(a.state.food),2);
});
test('opt-in food state validates and can be configured without granting supplies to the household',()=>{
 const s=createMinuteGame({profile:'basic'});
 const a=run(s,{type:'food.enable'}).state;
 assert.equal(preparedPortions(a.food),0);assert.equal(a.timeline.minute,0);
 const b=run(a,{type:'food.configure',mode:'manual',target:8,budgetCents:'2000'}).state;
 assert.equal(b.food.target,8);assert.equal(b.food.mode,'manual');assert.equal(b.food.budgetCents,'2000');
 assert.equal(executeMinuteCommand(b,{type:'food.enable'}).code,'FOOD_ALREADY_ENABLED');
 assert.deepEqual(loadMinuteGame(JSON.stringify(b)),b);
});
test('weekly automated food loop preserves work hours and reconciles resources',t=>{
 const s=createMinuteGame({profile:'learning',food:true});
 const r=auto(s,10080),d=r.state.food;
 assert.equal(r.state.timeline.minute,10080);assert.equal(r.paid,1800);
 assert.equal(r.receipts.filter(e=>e.reason==='daily.housing').length,7);
 assert.ok(d.cooked>=14);assert.ok(d.eaten>=14);
 assert.ok(r.state.needs.health>0);
 assert.ok(validateMinuteFood(d,10080));
 const actual=r.receipts.filter(e=>e.reason==='inventory.purchase').reduce((n,e)=>n-BigInt(e.deltaCents),0n);
 assert.equal(actual,BigInt(d.bought.rice)*85n+BigInt(d.bought.vegetables)*135n);
 assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-45000n);
 t.diagnostic(JSON.stringify({cooked:d.cooked,eaten:d.eaten,waste:d.homeWaste.meal,prepared:preparedPortions(d),spent:actual.toString(),paid:r.paid,health:r.state.needs.health/6000,minutes:r.activityMinutes}));
});
test('weekly batch simulation equals daily chunks with mid-activity reload',()=>{
 const s=createMinuteGame({profile:'learning',food:true}),whole=auto(s,10080);
 let current=s,moves=[],receipts=[];
 for(let day=0;day<7;day++){
  const r=auto(current,1440);current=loadMinuteGame(JSON.stringify(r.state));
  moves.push(...r.foodMovements);receipts.push(...r.receipts);
 }
 assert.deepEqual(current,whole.state);assert.deepEqual(moves,whole.foodMovements);assert.deepEqual(receipts,whole.receipts);
});

test('boundary projection equals minute-by-minute spoilage and replenishment',()=>{
 const d=prepared(),before=structuredClone(d);
 for(const end of [0,1439,1440,4320,5760,8640,10080]){
  assert.deepEqual(forecastMinuteFood(d,0,end),age(d,0,end));
 }
 assert.deepEqual(d,before);
});
test('shopping chooses fresh vegetables when a newly supplied lot is available',()=>{
 let d=createMinuteFood(0);
 d=planMinuteFood(d,'domestic.buy',{quantities:{rice:0,vegetables:14}},0,'work','45000').food;
 d=age(d,0,1440);
 const next=planMinuteFood(d,'domestic.buy',{quantities:{rice:0,vegetables:1}},1440,'work','45000').food;
 assert.ok(next.lots.some(l=>l.container==='bag'&&l.product==='vegetables'&&l.created===1440&&l.quantity===1));
 assert.equal(foodQuantity(next,'shop','vegetables'),15);
 assert.ok(validateMinuteFood(next,1440));
});
test('meal expiring before completion is unavailable and cannot stall automatic time',()=>{
 let d=createMinuteFood(0);
 d=planMinuteFood(d,'domestic.buy',{quantities:{rice:1,vegetables:1}},0,'work','45000').food;
 d=planMinuteFood(d,'domestic.store',{},0,'home','45000').food;
 d=age(d,0,45);
 d=planMinuteFood(d,'domestic.cook',{quantity:1},45,'home','45000').food;
 d=age(d,45,5785);
 assert.equal(preparedPortions(d),1);assert.equal(preparedPortionsAt(d,5810),0);
 const s=createMinuteGame({profile:'basic',food:true,minute:5785,week:weekOf('eat')});
 s.food=configureMinuteFood(d,{mode:'manual',target:14,budgetCents:'4400'},5785);
 const blocked=executeMinuteCommand(s,{type:'activity.start',id:'eat'});
 assert.equal(blocked.ok,false);assert.equal(blocked.code,'FOOD_STOCK');assert.equal(blocked.state,s);
 const r=auto(s,35);assert.equal(r.elapsed,35);
 assert.deepEqual(r.activityMinutes,{rest:35});assert.equal(r.state.food.eaten,0);
 assert.equal(r.state.food.homeWaste.meal,1);assert.equal(r.state.moneyCents,'45000');
});
test('purchase projection accounts for housing before completion, not at the same instant',()=>{
 const quantities={rice:1,vegetables:1};
 const late=createMinuteGame({profile:'basic',place:'work',minute:1430,food:true});
 late.moneyCents='220';
 const blocked=executeMinuteCommand(late,{type:'activity.start',id:'domestic.buy',quantities});
 assert.equal(blocked.code,'INSUFFICIENT_FUNDS');assert.equal(blocked.state,late);
 const exact=createMinuteGame({profile:'basic',place:'work',minute:1420,food:true});
 exact.moneyCents='220';
 const quote=quoteMinuteFoodCompletion(exact.food,'domestic.buy',{quantities},1420,'work','220');
 assert.equal(quote.costCents,'220');
 const r=run(start(exact,'domestic.buy',{quantities}),{type:'advance',minutes:20});
 assert.equal(r.elapsed,20);assert.equal(r.state.moneyCents,'-1200');
 assert.equal(foodQuantity(r.state.food,'bag'),2);
 assert.deepEqual(r.receipts.map(e=>e.reason),['inventory.purchase','daily.housing']);
});
test('six weeks of daily autonomous advance keep food, pay and budgets reconciled',t=>{
 let s=createMinuteGame({profile:'learning',food:true});
 const spending=new Map(),reports=[];let minDailyHealth=100;
 for(let week=0;week<6;week++){
  const before=s;let paid=0,purchases=0n,missed=0;
  for(let day=0;day<7;day++){
   const r=auto(s,1440);
   assert.equal(r.elapsed,1440,'week '+week+' day '+day+' '+r.code);
   paid+=r.paid;
   for(const m of r.foodMovements.filter(x=>x.id==='domestic.buy')){
    const w=clockParts(m.minute).weekIndex;
    spending.set(w,(spending.get(w)??0n)+BigInt(m.costCents));
    purchases+=BigInt(m.costCents);
   }
   missed+=r.decisions.filter(x=>x.reason==='no_prepared_meal').length;
   assert.equal(r.receipts.reduce((n,e)=>n+BigInt(e.deltaCents),0n),BigInt(r.state.moneyCents)-BigInt(s.moneyCents));
   assert.ok(validateMinuteFood(r.state.food,r.state.timeline.minute));
   s=loadMinuteGame(JSON.stringify(r.state));
   minDailyHealth=Math.min(minDailyHealth,s.needs.health/6000);
  }
  const report={week:week+1,paid,eaten:s.food.eaten-before.food.eaten,cooked:s.food.cooked-before.food.cooked,waste:s.food.homeWaste.meal-before.food.homeWaste.meal,spent:purchases.toString(),missed,health:s.needs.health/6000,balance:s.moneyCents};
  reports.push(report);t.diagnostic(JSON.stringify(report));
  assert.equal(paid,1800);assert.ok(report.eaten>=14,JSON.stringify(report));assert.ok(report.health>0);
 }
 assert.equal(s.timeline.minute,6*10080);
 assert.ok(minDailyHealth>=50,'minimum end-of-day health '+minDailyHealth);
 for(const amount of spending.values())assert.ok(amount<=4400n);
 assert.equal([...spending.values()].reduce((a,b)=>a+b,0n),BigInt(s.food.bought.rice)*85n+BigInt(s.food.bought.vegetables)*135n);
 t.diagnostic(JSON.stringify({weeks:reports.length,totalEaten:s.food.eaten,totalCooked:s.food.cooked,totalWaste:s.food.homeWaste.meal,minDailyHealth,balance:s.moneyCents,calendarWeekSpending:[...spending].map(([w,n])=>[w,n.toString()])}));
});

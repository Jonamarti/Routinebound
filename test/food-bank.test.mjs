import test from 'node:test';
import assert from 'node:assert/strict';
import {createFoodBank,advanceFoodBank,validateFoodBank,bankStock,foodAidEligibility,settleFoodAidVisit} from '../web/domain/food-bank.mjs';
import {createMinuteFood,validateMinuteFood,receiveFoodAidLots,foodQuantity,forecastMinuteFood,planMinuteFood} from '../web/domain/minute-food.mjs';

const day=1440;
const create=rules=>createFoodBank({rules}).bank;
const advance=(b,to)=>advanceFoodBank(b,to).bank;
const actor=(b,options={})=>({timeline:{minute:b.throughMinute},place:b.place,mobility:{position:{node:b.place}},moneyCents:'0',
 food:createMinuteFood(b.throughMinute),...options});
const collect=(b,id,a=actor(b))=>settleFoodAidVisit(b,id,a,{from:b.throughMinute-b.rules.visitMinutes,to:b.throughMinute});
const finish=(b,a,id,params={},place='home')=>planMinuteFood(a,id,params,b.throughMinute,place,'0').food;

test('bank opening stock is an explicit donor transfer and repeated advance cannot duplicate supply',()=>{
 const {bank,receipts}=createFoodBank();
 assert.equal(bankStock(bank,'rice'),60);assert.equal(bankStock(bank,'vegetables'),60);
 assert.deepEqual(receipts.map(r=>[r.reason,r.source,r.quantity]),[['aid.donation','donor.abstract',60],['aid.donation','donor.abstract',60]]);
 const again=advanceFoodBank(bank,0);
 assert.deepEqual(again.bank,bank);assert.deepEqual(again.receipts,[]);
 const one=advanceFoodBank(bank,day);
 assert.equal(bankStock(one.bank,'rice'),120);
 assert.equal(one.receipts.length,2);
 assert.deepEqual(advanceFoodBank(one.bank,day).receipts,[]);
 assert.throws(()=>advanceFoodBank(one.bank,0),{code:'AID_CLOCK'});
});

test('one shared withdrawal becomes ingredients in the real bag and then cooked meals, never cash or satiety',()=>{
 const b=advance(create(),500),a=actor(b),before=structuredClone(a);
 const result=collect(b,'p',a);
 assert.deepEqual(a,before);assert.equal(a.moneyCents,'0');
 assert.equal(result.receipt.costCents,'0');
 assert.equal(result.bank.given.rice,4);assert.equal(result.bank.given.vegetables,4);
 assert.equal(bankStock(result.bank,'rice'),56);
 assert.equal(bankStock(result.bank,'vegetables'),56);
 assert.deepEqual(result.food.aidReceived,{rice:4,vegetables:4});
 assert.deepEqual(result.food.bought,{rice:0,vegetables:0});
 assert.equal(result.food.weekSpentCents,'0');assert.equal(result.food.cooked,0);assert.equal(result.food.eaten,0);
 assert.equal(foodQuantity(result.food,'bag'),8);
 let food=finish(b,result.food,'domestic.store');
 food=finish(b,food,'domestic.cook',{quantity:4});
 assert.equal(food.cooked,4);assert.equal(foodQuantity(food,'fridge','meal'),4);
 food=finish(b,food,'eat');
 assert.equal(food.eaten,1);assert.equal(foodQuantity(food,'fridge','meal'),3);
 assert(validateMinuteFood(food,b.throughMinute));
 assert.equal(bankStock(b,'rice'),60,'source was mutated');
});

test('cash poverty, not employment status or accrued wage, determines access',()=>{
 const b=advance(create(),500);
 const a=actor(b,{moneyCents:'439',monthlyPayroll:{pendingCents:'100000'}});
 assert.deepEqual(foodAidEligibility(b,a),{eligible:true,available:0,minimumCostCents:'440',reason:'AID_ELIGIBLE'});
 assert.equal(foodAidEligibility(b,{...a,moneyCents:'440'}).reason,'AID_CAN_AFFORD_FOOD');
 const stocked=collect(b,'p',a);
 assert.equal(foodAidEligibility(b,{...a,food:stocked.food}).reason,'AID_FOOD_AVAILABLE');
 assert.equal(foodAidEligibility(b,{...a,food:null}).reason,'AID_INVENTORY_REQUIRED');
});

test('two competing residents cannot withdraw the same final package',()=>{
 const b=advance(create({capacityPerProduct:4,dailyDonationPortions:4}),500);
 const first=collect(b,'p'),before=structuredClone(first.bank);
 assert.throws(()=>collect(first.bank,'m'),{code:'AID_STOCK'});
 assert.deepEqual(first.bank,before);
 assert.equal(bankStock(first.bank,'rice'),0);assert.equal(first.bank.totalVisits,1);
});

test('daily service capacity is independent of warehouse stock and resets on the next day',()=>{
 const b=advance(create({maxDailyVisits:1}),500);
 const a=collect(b,'p');
 assert(bankStock(a.bank,'rice')>=4);
 assert.throws(()=>collect(a.bank,'m'),{code:'AID_DAILY_CAPACITY'});
 const tomorrow=advance(a.bank,day+500);
 assert.equal(tomorrow.dayVisits,0);
 const m=collect(tomorrow,'m');
 assert.equal(m.bank.dayVisits,1);assert.equal(m.bank.totalVisits,2);
});

test('same actor cannot replay a receipt or collect before the cooldown elapses',()=>{
 const b=advance(create(),500),first=collect(b,'p');
 const reload=JSON.parse(JSON.stringify(first.bank));
 assert(validateFoodBank(reload));
 assert.throws(()=>collect(reload,'p'),{code:'AID_COOLDOWN'});
 assert.throws(()=>collect(advance(reload,2*day+519),'p'),{code:'AID_COOLDOWN'});
 const eligibleAt=advance(reload,2*day+520);
 const next=collect(eligibleAt,'p');
 assert.equal(next.bank.totalVisits,2);
 assert.equal(next.bank.lastVisitByActor.p,2*day+520);
});

test('requires a timed visit at the physical bank during opening hours',()=>{
 const b=advance(create(),500),a=actor(b);
 assert.throws(()=>settleFoodAidVisit(b,'p',a,{from:499,to:500}),{code:'AID_VISIT_TIME'});
 assert.throws(()=>collect(b,'p',{...a,place:'home'}),{code:'AID_WRONG_LOCATION'});
 assert.throws(()=>collect(b,'p',{...a,mobility:{position:{node:'home'}}}),{code:'AID_WRONG_LOCATION'});
 const early=advance(create(),479);
 assert.throws(()=>collect(early,'p'),{code:'AID_CLOSED'});
 const late=advance(create(),1201);
 assert.throws(()=>collect(late,'p'),{code:'AID_CLOSED'});
});

test('a full bag rejects the complete transfer without consuming shared stock or visit quota',()=>{
 const b=advance(create(),500),a=actor(b);
 a.food=receiveFoodAidLots(a.food,[{product:'rice',quantity:40,created:0,expires:null}],500);
 const before=structuredClone({b,a});
 assert.throws(()=>collect(b,'p',a),{code:'FOOD_CAPACITY'});
 assert.deepEqual({b,a},before);
 assert.equal(b.totalVisits,0);
});

test('donations preserve production age at pickup and expire in the real household inventory',()=>{
 const b=advance(create(),2*day+500),a=actor(b),out=collect(b,'p',a);
 const veg=out.food.lots.find(l=>l.container==='bag'&&l.product==='vegetables');
 assert.equal(veg.created,0);assert.equal(veg.expires,3*day);
 const expired=forecastMinuteFood(out.food,b.throughMinute,3*day);
 assert.equal(foodQuantity(expired,'bag','vegetables'),0);
 assert.equal(expired.homeWaste.vegetables,4);
 assert.equal(expired.aidReceived.vegetables,4);
 assert(validateMinuteFood(expired,3*day));
});

test('daily versus weekly advance preserves supply, expiry, capacity and exact save facts',()=>{
 const initial=create({capacityPerProduct:12,dailyDonationPortions:6}),one=advance(initial,7*day);
 let split=initial;
 for(let d=1;d<=7;d++)split=advance(split,d*day);
 assert.deepEqual(one,split);
 assert(one.waste.vegetables>0);
 assert.equal(bankStock(one,'rice'),12);
 assert.deepEqual(JSON.parse(JSON.stringify(one)),one);
 assert(validateFoodBank(one));
 assert.throws(()=>advance(initial,7*day+1),{code:'AID_CLOCK'});
});

test('tampered bank or household ledgers reject without granting resources',()=>{
 const b=advance(create(),500),a=collect(b,'p');
 for(const patch of [{given:{rice:0,vegetables:4}},{dayVisits:0},{lastVisitByActor:{p:1}},{supplied:{rice:1000,vegetables:60}}]){
  assert.throws(()=>validateFoodBank({...a.bank,...patch}));
 }
 const invalid={...a.food,aidReceived:{rice:0,vegetables:4}};
 assert.throws(()=>validateMinuteFood(invalid,500),{code:'FOOD_INGREDIENT_CONSERVATION'});
 assert.throws(()=>receiveFoodAidLots(actor(b).food,[{product:'vegetables',quantity:1,created:0,expires:1000}],500),{code:'FOOD_AID_LOTS'});
});

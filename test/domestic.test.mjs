import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeDomestic,advanceDomestic,planDomestic,validateDomestic,domesticRules} from '../web/domain/domestic.mjs';
import {availableQuantity,usedCapacity} from '../web/domain/inventory.mjs';
const buy=(d,product,quantity,place='work')=>planDomestic(d,{type:'domestic.buy',product,quantity},d.hour,place);
const store=(d,product,quantity,place='home')=>planDomestic(d,{type:'domestic.store',product,quantity},d.hour,place);
const tick=d=>advanceDomestic(d,d.hour+1).domestic;
test('limited initial stock, empty player containers, explicit initial supply',()=>{
 const d=initializeDomestic(17);assert.equal(d.hour,17);assert.equal(usedCapacity(d.shop),40);
 assert.equal(usedCapacity(d.bag),0);assert.equal(usedCapacity(d.pantry),0);
 assert.deepEqual(d.supplied,{rice:24,vegetables:16,meal:0});assert.ok(validateDomestic(d,17));
 assert.deepEqual(initializeDomestic(17),d);
});
test('purchase and unload conserve stock, preserve expiry and quote exact cents',()=>{
 const d=initializeDomestic(5),snapshot=structuredClone(d);
 const p=buy(d,'vegetables',4);assert.equal(p.activity.costCents,'540');
 assert.equal(availableQuantity(p.domestic.shop,'vegetables',5),12);
 assert.equal(usedCapacity(p.domestic.bag),4);assert.equal(p.receipt.quantity,4);
 const home=store(tick(p.domestic),'vegetables',4);
 assert.equal(home.activity.costCents,'0');assert.equal(usedCapacity(home.domestic.bag),0);
 assert.equal(usedCapacity(home.domestic.pantry),4);
 assert.equal(home.domestic.pantry.lots[0].expiresHour,77);
 assert.equal(home.domestic.pantry.lots[0].createdHour,5);
 assert.deepEqual(d,snapshot);assert.ok(validateDomestic(home.domestic,6));
});
test('location, invalid products, stock and capacity reject without changes',()=>{
 let d=initializeDomestic(0),snap=structuredClone(d);
 for(const [fn,code] of [[()=>buy(d,'rice',1,'home'),'WRONG_LOCATION'],[()=>buy(d,'meal',1),'NOT_FOR_SALE'],[()=>buy(d,'other',1),'UNKNOWN_PRODUCT'],[()=>buy(d,'rice',1.5),'INVALID_QUANTITY'],[()=>buy(d,'rice',13),'CAPACITY_EXCEEDED'],[()=>store(d,'rice',1),'INSUFFICIENT_STOCK']]){
  assert.throws(fn,{code});assert.deepEqual(d,snap);
 }
 d=buy(d,'vegetables',12).domestic;d=store(d,'vegetables',12).domestic;
 assert.throws(()=>buy(d,'vegetables',5),{code:'INSUFFICIENT_STOCK'});
});
test('midnight replenishment fills only the missing quantity and is deterministic',()=>{
 let d=initializeDomestic(22);d=buy(d,'rice',3).domestic;d=tick(d);
 const a=advanceDomestic(d,24),b=advanceDomestic(d,24);
 assert.deepEqual(a,b);assert.equal(availableQuantity(a.domestic.shop,'rice',24),24);
 assert.equal(a.domestic.supplied.rice,27);assert.equal(a.receipts.length,1);assert.equal(a.receipts[0].quantity,3);
 assert.throws(()=>advanceDomestic(a.domestic,24),{code:'DOMESTIC_CLOCK'});
});
test('spoilage accounts for every lot, including those in bag and pantry',()=>{
 let d=initializeDomestic(0);d=buy(d,'vegetables',5).domestic;d=store(d,'vegetables',2).domestic;
 for(let h=1;h<=72;h++)d=tick(d);
 assert.equal(d.discarded.vegetables,16);
 assert.equal(availableQuantity(d.bag,'vegetables',72),0);assert.equal(availableQuantity(d.pantry,'vegetables',72),0);
 assert.equal(availableQuantity(d.shop,'vegetables',72),16);
 assert.ok(validateDomestic(d,72));
});
test('invalid domestic state fails closed',()=>{
 const d=initializeDomestic(0);
 for(const patch of [{hour:1},{nextId:0},{supplied:{...d.supplied,rice:23}},{discarded:{...d.discarded,rice:1}},{shop:{...d.shop,capacity:41}},{bag:{...d.bag,lots:[{...d.shop.lots[0],quantity:1}]}}])assert.throws(()=>validateDomestic({...d,...patch},0));
});
test('thirty-day lab with supply, transfer and spoilage reconciles every hour and roundtrip',()=>{
 let d=initializeDomestic(0);
 for(let h=0;h<720;h++){
  if(h%24===0){d=buy(d,'vegetables',1).domestic;d=store(d,'vegetables',1).domestic;}
  d=tick(d);assert.ok(validateDomestic(d,h+1));
  if(h%24===23)d=JSON.parse(JSON.stringify(d));
 }
 assert.ok(d.discarded.vegetables>0);assert.equal(availableQuantity(d.shop,'rice',720),domesticRules.stock.rice);
});

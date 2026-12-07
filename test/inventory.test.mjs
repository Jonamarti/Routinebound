import test from 'node:test';
import assert from 'node:assert/strict';
import {products,createInventory,createLot,validateInventory,usedCapacity,receiveLot,availableQuantity,removeQuantity,transferQuantity,purgeExpired} from '../web/domain/inventory.mjs';
const lot=(id,product,quantity,createdHour=0)=>createLot({id,product,quantity,createdHour});
const receive=(inv,l,h=l.createdHour)=>receiveLot(inv,l,h).inventory;
const make=(id='shop',capacity=100)=>createInventory(id,capacity);
const freeze=inv=>{inv.lots.forEach(Object.freeze);Object.freeze(inv.lots);return Object.freeze(inv);};
test('catalog and discrete lot contract',()=>{
 assert.ok(Object.isFrozen(products));assert.equal(lot('a','rice',1).expiresHour,null);
 assert.equal(lot('b','vegetables',2,5).expiresHour,77);assert.equal(lot('c','meal',1,5).expiresHour,53);
 for(const q of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'1'])assert.throws(()=>lot('a','rice',q));
 assert.throws(()=>lot('a','unknown',1),{code:'UNKNOWN_PRODUCT'});
 assert.throws(()=>lot('a','meal',1,Number.MAX_SAFE_INTEGER),{code:'QUANTITY_OVERFLOW'});
});
test('receive is immutable and capacity is exact',()=>{
 const empty=freeze(make('bag',3)),l=Object.freeze(lot('a','rice',3));
 const r=receiveLot(empty,l,0);assert.equal(usedCapacity(r.inventory),3);assert.equal(r.receipt.quantity,3);
 assert.deepEqual(empty.lots,[]);assert.throws(()=>receiveLot(r.inventory,lot('b','rice',1),0),{code:'CAPACITY_EXCEEDED'});
 assert.equal(usedCapacity(r.inventory),3);
});
test('FIFO selects oldest receipt then stable lot ID, not array order',()=>{
 let s=make();s=receive(s,lot('b','rice',2),2);s=receive(s,lot('a','rice',3),2);s=receive(s,lot('z','rice',3),4);s.lots.reverse();
 const r=removeQuantity(freeze(s),'rice',6,4);
 assert.deepEqual(r.receipt.lots,[{id:'a',quantity:3},{id:'b',quantity:2},{id:'z',quantity:1}]);
 assert.equal(usedCapacity(r.inventory),2);assert.equal(usedCapacity(s),8);
});
test('expiry boundary is inclusive and expired lots never satisfy a withdrawal',()=>{
 const s=receive(receive(make(),lot('old','meal',5)),lot('fresh','meal',2,47),47);
 assert.equal(availableQuantity(s,'meal',47),7);assert.equal(availableQuantity(s,'meal',48),2);
 assert.throws(()=>removeQuantity(s,'meal',3,48),{code:'INSUFFICIENT_STOCK'});
 assert.deepEqual(removeQuantity(s,'meal',2,48).receipt.lots,[{id:'fresh',quantity:2}]);
});
test('explicit purge accounts for waste and frees capacity exactly once',()=>{
 const s=receive(receive(make('bag',6),lot('old','meal',4)),lot('rice','rice',2));
 assert.throws(()=>receiveLot(s,lot('more','rice',1),48),{code:'CAPACITY_EXCEEDED'});
 const p=purgeExpired(freeze(s),48);assert.equal(p.receipt.quantity,4);assert.equal(p.receipt.lots[0].id,'old');
 assert.equal(usedCapacity(p.inventory),2);assert.equal(purgeExpired(p.inventory,48).receipt.quantity,0);
 assert.equal(usedCapacity(s),6);
});
test('transfer splits lots, preserves production age and reconciles both containers',()=>{
 let s=receive(receive(make(),lot('a','vegetables',2)),lot('b','vegetables',5,1),1);
 const d=receive(make('pantry',10),lot('existing','rice',1),1);
 const r=transferQuantity(freeze(s),freeze(d),{product:'vegetables',quantity:4,hour:3,transferId:'tx1'});
 assert.equal(usedCapacity(r.from),3);assert.equal(usedCapacity(r.to),5);
 assert.equal(usedCapacity(s)+usedCapacity(d),usedCapacity(r.from)+usedCapacity(r.to));
 assert.deepEqual(r.receipt.lots.map(l=>[l.sourceLotId,l.targetLotId,l.quantity,l.expiresHour]),[['a','tx1:0',2,72],['b','tx1:1',2,73]]);
 assert.equal(availableQuantity(r.to,'vegetables',72),2);
 assert.equal(r.to.lots.find(l=>l.id==='tx1:0').createdHour,0);
});
test('transfer failure is atomic for capacity, stock, same inventory and duplicate IDs',()=>{
 const s=freeze(receive(make(),lot('a','rice',5))),d=freeze(make('bag',2));
 const opts={product:'rice',quantity:3,hour:0,transferId:'t'};
 assert.throws(()=>transferQuantity(s,d,opts),{code:'CAPACITY_EXCEEDED'});
 assert.throws(()=>transferQuantity(s,make('bag',10),{...opts,quantity:6}),{code:'INSUFFICIENT_STOCK'});
 assert.throws(()=>transferQuantity(s,s,opts),{code:'SAME_INVENTORY'});
 const conflict=receive(make('bag'),lot('t:0','rice',1));
 assert.throws(()=>transferQuantity(s,conflict,opts),{code:'LOT_ID_CONFLICT'});
 assert.equal(usedCapacity(s),5);assert.equal(usedCapacity(d),0);assert.equal(usedCapacity(conflict),1);
});
test('repeated receipt cannot merge incompatible provenance or receipt time',()=>{
 const s=receive(make(),lot('a','rice',2),0);
 assert.equal(usedCapacity(receive(s,lot('a','rice',1),0)),3);
 assert.throws(()=>receiveLot(s,lot('a','rice',1),1),{code:'LOT_ID_CONFLICT'});
 assert.throws(()=>receiveLot(s,lot('a','meal',1),0),{code:'LOT_ID_CONFLICT'});
 assert.throws(()=>receiveLot(s,lot('expired','meal',1),48),{code:'EXPIRED_LOT'});
});
test('malformed saves, overflow and future lots fail closed',()=>{
 const s=receive(make(),lot('a','meal',2,1),1);
 for(const inv of [{...s,capacity:1},{...s,lots:[...s.lots,...s.lots]},{...s,lots:[{...s.lots[0],expiresHour:null}]},{...s,lots:[{...s.lots[0],quantity:0}]}])assert.throws(()=>validateInventory(inv));
 assert.throws(()=>availableQuantity(s,'meal',0),{code:'FUTURE_LOT'});
 assert.throws(()=>availableQuantity(s,'meal',-1),{code:'INVALID_HOUR'});
 const huge=receive(make('large',Number.MAX_SAFE_INTEGER),lot('huge','rice',Number.MAX_SAFE_INTEGER));
 assert.throws(()=>validateInventory({...huge,lots:[...huge.lots,lot('extra','rice',1)]}),{code:'QUANTITY_OVERFLOW'});
});
test('declared transfer matrix conserves every unit or rejects unchanged',()=>{
 let cells=0;
 for(const stock of [0,1,3,7])for(const cap of [0,1,4,8])for(const q of [1,2,4,8])for(const hour of [0,47,48]){
  let s=make('shop',8);if(stock)s=receive(s,lot('a','meal',stock));
  const d=make('bag',cap),before=JSON.stringify([s,d]);const allowed=q<=cap&&q<=stock&&hour<48;
  if(allowed){const r=transferQuantity(s,d,{product:'meal',quantity:q,hour,transferId:'matrix'});assert.equal(usedCapacity(r.from)+usedCapacity(r.to),stock);assert.equal(usedCapacity(r.to),q);}
  else assert.throws(()=>transferQuantity(s,d,{product:'meal',quantity:q,hour,transferId:'matrix'}));
  assert.equal(JSON.stringify([s,d]),before);cells++;
 }assert.equal(cells,192);
});
test('multi-day transfers and spoilage reconcile across JSON round trips',()=>{
 let shop=make('shop',100),bag=make('bag',20),pantry=make('pantry',100),introduced=0,waste=0,consumed=0;
 for(let day=0;day<30;day++){
  const hour=day*24;
  for(const key of ['shop','bag','pantry']){
   const inv=key==='shop'?shop:key==='bag'?bag:pantry,p=purgeExpired(inv,hour);waste+=p.receipt.quantity;
   if(key==='shop')shop=p.inventory;else if(key==='bag')bag=p.inventory;else pantry=p.inventory;
  }
  shop=receive(shop,lot('stock'+day,'vegetables',6,hour),hour);introduced+=6;
  let t=transferQuantity(shop,bag,{product:'vegetables',quantity:4,hour,transferId:'buy'+day});shop=t.from;bag=t.to;
  t=transferQuantity(bag,pantry,{product:'vegetables',quantity:4,hour:hour+1,transferId:'home'+day});bag=t.from;pantry=t.to;
  pantry=removeQuantity(pantry,'vegetables',2,hour+1).inventory;consumed+=2;
  [shop,bag,pantry]=JSON.parse(JSON.stringify([shop,bag,pantry]));
  [shop,bag,pantry].forEach(validateInventory);
  assert.equal(usedCapacity(shop)+usedCapacity(bag)+usedCapacity(pantry)+waste+consumed,introduced);
 }
});

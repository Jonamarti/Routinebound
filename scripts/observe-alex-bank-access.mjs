import assert from 'node:assert/strict';
import {executeMinuteCommand,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {bankStock} from '../web/domain/food-bank.mjs';
import {foodQuantity} from '../web/domain/minute-food.mjs';

export function forkBankAccess(canonical){
 const before=JSON.stringify(canonical);
 let state=structuredClone(canonical);
 const start=state.timeline.minute, home=state.place, money=state.moneyCents, occupation=state.timeline.activity?.id??null;
 const stock=()=>Object.fromEntries(['rice','vegetables'].map(id=>[id,bankStock(state.foodBank,id)]));
 const result={start,home,money,occupation,stockAtStart:stock(),steps:[]};
 function run(command,stage){
  const r=executeMinuteCommand(state,command);
  if(!r.ok){
   assert.deepEqual(r.state,state);
   result.blocked={stage,code:r.code,minute:state.timeline.minute,stock:stock()};
   return null;
  }
  state=r.state;
  result.steps.push({stage,minute:state.timeline.minute,place:state.place,code:r.code});
  if(state.event||state.initiative?.pending){
   result.blocked={stage,code:'AID_DECISION_PENDING',minute:state.timeline.minute,stock:stock()};
   return null;
  }
  return r;
 }
 try{
  if(state.timeline.activity&&!run({type:'activity.cancel'},'cancel_planned_activity'))return result;
  if(state.place!=='food-bank'){
   if(!run({type:'activity.start',id:'travel',destination:'food-bank'},'begin_walk'))return result;
   if(!run({type:'advance',minutes:state.timeline.activity.end-state.timeline.minute},'walk'))return result;
   if(state.place!=='food-bank'){
    result.blocked={stage:'walk',code:'NO_PHYSICAL_ARRIVAL',minute:state.timeline.minute,stock:stock()};
    return result;
   }
  }
  result.arrival=state.timeline.minute;
  result.stockAtArrival=stock();
  const bagBefore=foodQuantity(state.food,'bag'), receivedBefore=state.food.aidReceived?.rice??0;
  if(!run({type:'foodBank.collect'},'authorize'))return result;
  assert.equal(foodQuantity(state.food,'bag'),bagBefore);
  const completed=run({type:'advance',minutes:state.timeline.activity.end-state.timeline.minute},'complete');
  if(!completed)return result;
  const receipt=completed.aidReceipts?.find(r=>r.reason==='aid.collection'&&r.actorId==='p');
  if(!receipt){
   result.blocked={stage:'complete',code:completed.aidReceipts?.find(r=>r.actorId==='p')?.reason??'NO_TRANSFER',
    minute:state.timeline.minute,stock:stock()};
   return result;
  }
  const received=(state.food.aidReceived?.rice??0)-receivedBefore;
  assert.equal(received,state.foodBank.rules.packagePortions);
  assert.equal(state.moneyCents,money);
  validateMinuteGame(state);
  result.collected={minute:state.timeline.minute,elapsed:state.timeline.minute-start,receivedPerProduct:received,stock:stock()};
  return result;
 }finally{assert.equal(JSON.stringify(canonical),before,'fork mutated its base world');}
}

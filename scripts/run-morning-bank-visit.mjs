import assert from 'node:assert/strict';
import {bankStock} from '../web/domain/food-bank.mjs';
import {foodQuantity} from '../web/domain/minute-food.mjs';

export function runMorningBankVisit({execute,read,morning}){
 const start=read().timeline.minute, deadline=start+180;
 const consumedBefore=read().food.eaten;
 const receivedBefore=read().food.aidReceived?.rice??0;
 const row={from:start,origin:read().place,mode:morning,legs:[],denials:[],arrived:null,received:0};
 const allowable=new Set(['AID_STOCK','AID_COOLDOWN','AID_FOOD_AVAILABLE','AID_CAN_AFFORD_FOOD','FOOD_CAPACITY','AID_DAILY_CAPACITY']);
 const advance=n=>{
  if(n<=0)return;
  const r=execute({type:'advance',minutes:n});
  if(r.elapsed!==n||read().event||read().initiative?.pending)throw Object.assign(new Error('SESSION_INTERRUPTED'),{code:'SESSION_INTERRUPTED'});
 };
 const startAct=(id,extra={})=>execute({type:'activity.start',id,...extra});
 const rest=n=>{if(n>0){startAct('rest',{duration:n});advance(n);}};
 const walk=destination=>{
  if(read().place===destination)return;
  const begin=read().timeline.minute;
  startAct('travel',{destination});
  advance(read().timeline.activity.end-begin);
  assert.equal(read().place,destination);
  row.legs.push({destination,minutes:read().timeline.minute-begin});
 };
 try{
  if(read().event||read().initiative?.pending)throw Object.assign(new Error('SESSION_INTERRUPTED'),{code:'SESSION_INTERRUPTED'});
  if(read().timeline.activity)execute({type:'activity.cancel'});
  walk('food-bank');
  row.arrived=read().timeline.minute;
  row.stockAtArrival=bankStock(read().foodBank,'rice');
  if(morning==='collect'){
   let authorized=false;
   try{execute({type:'foodBank.collect'});authorized=true;}
   catch(e){if(!allowable.has(e.code))throw e;row.denials.push(e.code);}
   if(authorized){
    const pre=read().timeline.minute;
    advance(read().timeline.activity.end-pre);
    row.received=(read().food.aidReceived?.rice??0)-receivedBefore;
    if(!row.received)row.denials.push('NO_TRANSFER_AT_COMPLETION');
   }else rest(20);
  }else rest(20);
  walk('home');
  if(row.received){
   const storeAt=read().timeline.minute;
   startAct('domestic.store');
   advance(read().timeline.activity.end-storeAt);
   assert(foodQuantity(read().food,'pantry','rice')>=row.received);
   const cookAt=read().timeline.minute;
   startAct('domestic.cook',{quantity:row.received});
   advance(read().timeline.activity.end-cookAt);
   const eatAt=read().timeline.minute;
   startAct('eat');
   advance(read().timeline.activity.end-eatAt);
  }
  assert(read().timeline.minute<=deadline,'Fixed intervention window insufficient');
  rest(deadline-read().timeline.minute);
 }catch(e){
  if(e.code!=='SESSION_INTERRUPTED')throw e;
  row.interrupted=e.code;
 }
 row.to=read().timeline.minute;
 row.eatenDuring=read().food.eaten-consumedBefore;
 row.cashAfter=read().moneyCents;
 return row;
}

// Cut D1 (#55): advisory, bounded provisioning for the existing domestic lab.
// Projection uses the same inventory and settlement contracts as live commands.
// It deliberately does not forecast learning, needs, events or future player choices.
import {activities} from '../engine.mjs';
import {assertState,executeCommand} from './commands.mjs';
import {advanceDomestic,planDomestic,recipes} from '../domain/domestic.mjs';
import {availableQuantity} from '../domain/inventory.mjs';
import {settleHour,validMoney} from '../domain/economy.mjs';

const recipeId='rice-vegetables';
const ingredients=Object.keys(recipes[recipeId].inputs);
const maxTarget=recipes[recipeId].maxPortions;
const maxSteps=20;
const knownBlocks=new Set(['INSUFFICIENT_STOCK','CAPACITY_EXCEEDED','INSUFFICIENT_FUNDS','BUDGET_LIMIT','PLAN_LIMIT']);
function fail(code){throw Object.assign(new Error(code),{code});}
function quantity(s,container,product){return availableQuantity(s.domestic[container],product,s.hour);}
function ready(s){return quantity(s,'pantry','meal');}
function nextAction(s,goal){
 const n=goal-ready(s);
 if(s.place==='home'){
  if(ingredients.every(p=>quantity(s,'pantry',p)>=n))return {type:'domestic.cook',recipe:recipeId,quantity:n};
  for(const p of ingredients){
   const amount=Math.min(Math.max(0,n-quantity(s,'pantry',p)),quantity(s,'bag',p));
   if(amount>0)return {type:'domestic.store',product:p,quantity:amount};
  }
 }
 const missing=ingredients.map(p=>[p,Math.max(0,n-quantity(s,'pantry',p)-quantity(s,'bag',p))]).filter(([,n])=>n>0);
 if(!missing.length)return {type:'move',id:'home'};
 if(s.place!=='work')return {type:'move',id:'work'};
 const [product,amount]=missing[0];
 return {type:'domestic.buy',product,quantity:amount};
}
function project(start,goal,budget){
 let s={hour:start.hour,place:start.place,moneyCents:start.moneyCents,domestic:start.domestic};
 let cost=0n;const commands=[];
 for(let i=0;i<maxSteps;i++){
  if(ready(s)>=goal)return {commands,projectedHours:commands.length,purchaseCents:cost.toString(),projectedPortions:ready(s),projectedBalanceCents:s.moneyCents};
  const command=nextAction(s,goal);
  let domestic=s.domestic,activity=activities.travel,place=s.place;
  if(command.type==='move'){
   if(command.id===place)fail('PLAN_LIMIT');
   place=command.id;
  }else{
   const planned=planDomestic(domestic,command,s.hour,place);
   domestic=planned.domestic;activity=planned.activity;
   cost+=BigInt(activity.costCents);
   if(cost>budget)fail('BUDGET_LIMIT');
  }
  const hour=s.hour+1;
  const moneyCents=settleHour(s.moneyCents,command.type==='move'?'travel':command.type,activity,hour).balance;
  domestic=advanceDomestic(domestic,hour).domestic;
  s={hour,place,moneyCents,domestic};commands.push(command);
 }
 fail('PLAN_LIMIT');
}
// Target is total ready portions, not additional ones. Budget is the total
// ingredient purchase allowance for this invocation; housing is separate but
// included in the projected wallet. No implicit supply, reservation or payment.
export function planProvision(state,{targetPortions=2,budgetCents='880'}={}){
 assertState(state);
 if(!Number.isSafeInteger(targetPortions)||targetPortions<1||targetPortions>maxTarget)fail('INVALID_TARGET');
 if(!validMoney(budgetCents)||BigInt(budgetCents)<0n)fail('INVALID_BUDGET');
 const base={targetPortions,budgetCents,commands:[],projectedHours:0,purchaseCents:'0',projectedBalanceCents:state.moneyCents};
 if(state.domestic===null)return {...base,status:'BLOCKED',reason:'DOMESTIC_DISABLED',currentPortions:0,projectedPortions:0};
 const currentPortions=ready(state),result={...base,currentPortions,projectedPortions:currentPortions};
 if(state.event)return {...result,status:'BLOCKED',reason:'EVENT_PENDING'};
 if(currentPortions>=targetPortions)return {...result,status:'READY',reason:null};
 let reason=null;
 for(let goal=targetPortions;goal>currentPortions;goal--){
  try{
   const p=project(state,goal,BigInt(budgetCents));
   return {...result,...p,status:goal===targetPortions?'PLANNED':'PARTIAL',reason:goal===targetPortions?null:reason};
  }catch(e){if(!knownBlocks.has(e.code))throw e;reason??=e.code;}
 }
 return {...result,status:'BLOCKED',reason};
}
// Execute only the projected ordinary commands. Each command is independently
// transactional; an actual event interrupts the batch with its committed prefix.
// No plan forecasts hidden events. Re-invoke explicitly to resume.
export function executeProvision(state,options){
 const plan=planProvision(state,options);
 let next=state,trace=[],spent=0n;
 if(!plan.commands.length)return {state:next,plan,status:plan.status,reason:plan.reason,purchaseCents:'0',trace};
 for(const command of plan.commands){
  if(next.event)return {state:next,plan,status:'INTERRUPTED',reason:'EVENT_PENDING',purchaseCents:spent.toString(),trace};
  const r=executeCommand(next,command);
  if(!r.ok)return {state:next,plan,status:'INTERRUPTED',reason:r.code,purchaseCents:spent.toString(),trace};
  next=r.state;trace.push(...r.trace);
  for(const entry of r.trace.flatMap(t=>t.moneyLedger))if(entry.reason==='inventory.purchase')spent-=BigInt(entry.deltaCents);
 }
 return {state:next,plan,status:next.event?'INTERRUPTED':plan.status==='PARTIAL'?'PARTIAL':'COMPLETED',reason:next.event?'EVENT_PENDING':plan.reason,purchaseCents:spent.toString(),trace};
}

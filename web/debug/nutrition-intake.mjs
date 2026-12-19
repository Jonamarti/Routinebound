// #125: QA-only evidence from committed, canonical consumption ledgers.
// No new counter, food entitlement, nutrient coefficients or gameplay effect.
import {validMinute} from '../domain/clock.mjs';
import {validateMinuteFood} from '../domain/minute-food.mjs';
import {validateNpcFood} from '../domain/npc-food.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const actorKey=x=>typeof x==='string'&&/^[A-Za-z0-9._-]{1,96}$/.test(x);
const counter=n=>Number.isSafeInteger(n)&&n>=0;

export function intakeCheckpoint(actorId,actor){
 const minute=actor?.timeline?.minute;
 check(actorKey(actorId)&&validMinute(minute),'INVALID_INTAKE_CHECKPOINT');
 check(!(actor.food&&actor.npcFood),'AMBIGUOUS_INTAKE_MODEL');
 if(actor.food){
  validateMinuteFood(actor.food,minute);
  return {actorId,minute,model:'inventory',consumed:actor.food.eaten};
 }
 if(actor.npcFood){
  validateNpcFood(actor.npcFood,minute);
  return {actorId,minute,model:'aggregate',consumed:actor.npcFood.consumed};
 }
 return {actorId,minute,model:null,consumed:null};
}

function validCheckpoint(p){
 return actorKey(p?.actorId)&&validMinute(p.minute)&&
  (p.model===null?p.consumed===null:['inventory','aggregate'].includes(p.model)&&counter(p.consumed));
}

// Scope is precisely (before.minute, after.minute], not a guessed daily
// distribution. Only checkpoints from one continuous trajectory may be paired.
export function consumedWithin(before,after){
 check(validCheckpoint(before)&&validCheckpoint(after),'INVALID_INTAKE_CHECKPOINT');
 check(before.actorId===after.actorId&&before.minute<=after.minute,'INVALID_INTAKE_WINDOW');
 const info={actorId:before.actorId,from:before.minute,toInclusive:after.minute};
 if(before.model===null||before.model!==after.model)
  return {...info,status:'unobserved',portions:null,recipePortions:null};
 check(before.consumed<=after.consumed&&
  (before.minute!==after.minute||before.consumed===after.consumed),'INVALID_INTAKE_CONTINUITY');
 const portions=after.consumed-before.consumed;
 // Detailed food has exactly the current single recipe; aggregate stock
 // deliberately has no per-portion recipe or ingredient provenance.
 return {...info,status:'observed',portions,recipePortions:before.model==='inventory'
  ?{rice:portions,vegetables:portions}:null};
}

// #125: observation only. The aggregate stock pools purchased and donated
// portions, so do not impose FIFO, a recipe or a nutrient contribution.
export function npcFoodSourceBounds(actorId,before,after){
 const from=before?.timeline?.minute,to=after?.timeline?.minute;
 check(actorKey(actorId)&&validMinute(from)&&validMinute(to)&&from<=to,'INVALID_INTAKE_WINDOW');
 const info={actorId,from,toInclusive:to};
 check(!(before.food&&before.npcFood)&&!(after.food&&after.npcFood),'AMBIGUOUS_INTAKE_MODEL');
 if(!before.npcFood||!after.npcFood)return {...info,status:'unobserved',portions:null,donated:null,purchased:null};
 const a=before.npcFood,b=after.npcFood;
 validateNpcFood(a,from);validateNpcFood(b,to);
 const portions=b.consumed-a.consumed;
 const newDonated=b.donated-a.donated,newPurchased=b.purchased-a.purchased;
 check(Math.min(portions,newDonated,newPurchased)>=0&&
  (from!==to||[portions,newDonated,newPurchased].every(n=>n===0)),'INVALID_INTAKE_CONTINUITY');
 // At most the smaller of initial reserve and lifetime arrivals of one
 // source can be that source. Cap new arrivals at the interval's meals.
 const upper=(initial,add)=>add>=portions?portions:add+Math.min(a.reserve,initial,portions-add);
 const maxDonated=upper(a.donated,newDonated),maxPurchased=upper(a.purchased,newPurchased);
 check(maxDonated>=portions-maxPurchased,'INVALID_INTAKE_CONTINUITY');
 return {...info,status:'bounded',portions,
  donated:{min:portions-maxPurchased,max:maxDonated},
  purchased:{min:portions-maxDonated,max:maxPurchased}};
}

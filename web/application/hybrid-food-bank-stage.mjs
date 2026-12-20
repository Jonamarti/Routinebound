// Laboratory boundary, not connected to the indexed owner or its public commands.
// The caller stages real actor prefixes and assembles their canonical shape;
// this function does not authorize visits, execute another clock or commit.
import {advanceHybridPlayerPrefix,validateMinuteGame} from './minute-engine.mjs';
import {aidActivityId,nextFoodBankBoundary,settleFoodBankBoundary} from './food-bank-world.mjs';

import {npcActor} from './minute-population.mjs';
import {npcSocialSessions} from '../domain/npc-social-state.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};

/** Only Alex's completed decisions, not donor lots, stock, other recipients
 * or their eligibility. Keep this explicit if private receipts gain fields.
 * @param {readonly object[]} receipts
 */
function playerReceipts(receipts){
 return receipts.flatMap(r=>{
  if(r.target!=='p')return [];
  if(r.reason==='aid.denied')return [{reason:r.reason,minute:r.minute,from:r.from,code:r.code}];
  if(r.reason==='aid.collection')return [{reason:r.reason,minute:r.minute,from:r.from,
   quantities:{rice:r.quantities.rice,vegetables:r.quantities.vegetables},costCents:r.costCents}];
  return [];
 });
}

/** Stage a whole granular-shaped world at one owned transaction prefix.
 * Both snapshots are internal inputs, never browser-supplied commands.
 * @param {Parameters<typeof settleFoodBankBoundary>[0]} before
 * @param {Parameters<typeof settleFoodBankBoundary>[1]} prefix
 */
export function stageHybridFoodBankBoundary(before,prefix){
 validateMinuteGame(before);
 check(Object.hasOwn(before,'foodBank')&&before.population,'HYBRID_AID_WORLD_REQUIRED');
 const from=before.timeline.minute,to=prefix?.state?.timeline?.minute;
 check(prefix?.ok===true&&Number.isSafeInteger(to)&&to>from&&prefix.elapsed===to-from&&
  !Object.hasOwn(prefix.state,'foodBank')&&!Object.hasOwn(prefix,'aidReceipts')&&
  nextFoodBankBoundary(before,to)===to,'HYBRID_AID_PREFIX');
 const roster=Object.keys(before.population.actors);
 const ids=Object.keys(prefix.state.population?.actors??{});
 const reports=prefix.npcReports??{};
 check(ids.length===roster.length&&Object.keys(reports).length===roster.length&&
  roster.every(id=>Object.hasOwn(prefix.state.population.actors,id)&&reports[id]?.elapsed===prefix.elapsed),
  'HYBRID_AID_ACTOR_FRONTIER');
 // Don't expose aliases of the uncommitted actor draft to a later hook.
 const staged=settleFoodBankBoundary(before,structuredClone(prefix));
 validateMinuteGame(staged.state);
 const privateAidReceipts=staged.aidReceipts??[];
 return {state:staged.state,privateAidReceipts,playerAidReceipts:playerReceipts(privateAidReceipts)};
}

/** Lab-only dispatch of an already authorized, unreserved detailed visit.
 * Authority is the validated world owner's snapshot, never a supplied
 * actor or player command. Does not grant food or touch the bank.
 * @param {Parameters<typeof settleFoodBankBoundary>[0]} world
 * @param {{readonly id:string, readonly kind:'detailed'|'compact'}} selection
 * @param {number} to
 */
export function advanceDetailedHybridAidVisitor(world,selection,to){
 validateMinuteGame(world);
 const id=selection?.id,from=world.timeline.minute;
 check(world.foodBank&&selection?.kind==='detailed'&&Object.keys(selection).length===2&&
  typeof id==='string'&&Object.hasOwn(world.population?.actors??{},id),'HYBRID_AID_NO_DETAIL');
 const actor=npcActor(world,id),a=actor.timeline.activity;
 check(a?.id===aidActivityId&&!a.secondary&&!actor.event&&actor.place===world.foodBank.place&&
  actor.mobility?.position?.node===world.foodBank.place&&actor.npcFood&&
  world.encounters?.active?.npcId!==id&&
  !(world.npcSocial&&npcSocialSessions(world.npcSocial).some(session=>session.participants.includes(id))),
  'HYBRID_AID_NOT_ORDINARY_VISIT');
 check(Number.isSafeInteger(to)&&to>from&&to<=a.end&&nextFoodBankBoundary(world,to)===to,
  'HYBRID_AID_FRONTIER');
 // Carry the current world decision into the actor kernel, but do not
 // duplicate that policy in the returned resident state.
 const out=advanceHybridPlayerPrefix({...actor,automaticHydration:world.automaticHydration===true},
  {type:'advance',minutes:to-from});
 check(out.ok&&out.elapsed===to-from&&out.activityMinutes[aidActivityId]===out.elapsed&&
  !Object.hasOwn(out,'aidReceipts'),'HYBRID_AID_VISIT_PREFIX');
 const {automaticHydration,...state}=out.state;
 return {...out,state};
}

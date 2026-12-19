// Laboratory boundary, not connected to the indexed owner or its public commands.
// The caller stages real actor prefixes and assembles their canonical shape;
// this function does not authorize visits, execute another clock or commit.
import {validateMinuteGame} from './minute-engine.mjs';
import {nextFoodBankBoundary,settleFoodBankBoundary} from './food-bank-world.mjs';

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

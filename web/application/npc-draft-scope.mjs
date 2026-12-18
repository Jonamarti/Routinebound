// #38 L5b: reuse only a detached read-only agenda within one private
// multi-slice NPC transaction. No persistent cache and no cross-call sharing.
// M2c4: try a bounded ordinary-tree copy of the remaining private graph.
// Nonordinary data retains the original full native clone path.
import {validateDistrictRoster} from '../domain/district.mjs';
// Exactly the identity fields read by validateDistrictRoster. Distinguish an
// absent optional field from an own field containing undefined: some checks
// use hasOwn. Legacy identity records are mutable, even inside a transaction.
const rosterFields=['id','home','job','workplace','studyPlace','socialPlace','trainingPlace','partTimeWorkplace'];
const absent=Symbol('absent roster property');
function ordinaryRosterPrototype(){
 return rosterFields.every(key=>!Object.hasOwn(Object.prototype,key));
}
function rosterKey(identity){
 if(!identity||Object.getPrototypeOf(identity)!==Object.prototype)return null;
 const values=[];
 for(const key of rosterFields){
  const d=Object.getOwnPropertyDescriptor(identity,key);
  if(!d){values.push(absent);continue;}
  if(!Object.hasOwn(d,'value')||(d.value!==undefined&&d.value!==null&&typeof d.value!=='string'))return null;
  values.push(d.value);
 }
 return values;
}
const sameRosterKey=(a,b)=>a!==null&&b!==null&&a.length===b.length&&a.every((value,i)=>Object.is(value,b[i]));
const readOnlyWeekCommands=new Set(['routine.advance','advance','activity.start','activity.cancel','secondary.start','secondary.cancel']);
function ordinaryArray(a,length){
 return Array.isArray(a)&&Object.getPrototypeOf(a)===Array.prototype&&a.length===length&&Object.keys(a).length===length;
}
// Inspect only the FIRST full clone. Native cloning has already detached
// input data, normalized ordinary property descriptors and preserved aliases.
// Exotic graphs, additional agenda properties, and repeated or cyclic
// objects outside the week use the complete-clone fallback.
// I3f: a borrowed validation-only template must have immutable own data
// at BOTH levels. A frozen outer array or a frozen getter is insufficient.
// These facts are independent of actor time, identity and mutable needs.
function immutableDenseWeek(week){
 if(!ordinaryArray(week,7)||!Object.isFrozen(week))return false;
 for(let d=0;d<7;d++){
  const row=Object.getOwnPropertyDescriptor(week,String(d)),day=row?.value;
  if(!row||!Object.hasOwn(row,'value')||!ordinaryArray(day,24)||!Object.isFrozen(day))return false;
  for(let h=0;h<24;h++){
   const cell=Object.getOwnPropertyDescriptor(day,String(h));
   if(!cell||!Object.hasOwn(cell,'value')||typeof cell.value!=='string')return false;
  }
 }
 return true;
}
function detachableWeek(actor){
 const week=actor.week;
 if(!ordinaryArray(week,7))return false;
 const agenda=new Set([week]);
 for(let d=0;d<7;d++){
  if(!Object.hasOwn(week,d))return false;
  const day=week[d];if(!ordinaryArray(day,24))return false;
  for(let h=0;h<24;h++)if(!Object.hasOwn(day,h)||typeof day[h]!=='string')return false;
  agenda.add(day);
 }
 const seen=new Set(),pending=[actor];
 while(pending.length){
  const node=pending.pop();
  if(agenda.has(node)||seen.has(node))return false;
  seen.add(node);
  if(seen.size>256)return false;
  const prototype=Object.getPrototypeOf(node);
  if(prototype!==Object.prototype&&!(Array.isArray(node)&&prototype===Array.prototype))return false;
  for(const key of Object.keys(node)){
   if(node===actor&&key==='week')continue;
   const child=node[key];if(child!==null&&typeof child==='object')pending.push(child);
  }
 }
 return true;
}
// The first native clone removes external getters/proxies and normalizes
// descriptors. Later internal actor transitions create ordinary data. Still
// guard every candidate, rather than treating a previously eligible week
// as proof that the rest of the graph has never changed.
const unsupportedTree=Symbol('unsupported NPC draft tree');
function clonePrivateTree(value,seen,budget,depth=0){
 if(value===null)return value;
 const type=typeof value;
 if(type==='undefined'||type==='string'||type==='number'||type==='boolean'||type==='bigint')return value;
 if(type!=='object'||depth>16||seen.has(value)||++budget.nodes>256)throw unsupportedTree;
 const array=Array.isArray(value);
 if(Object.getPrototypeOf(value)!==(array?Array.prototype:Object.prototype))throw unsupportedTree;
 if(array&&value.length>4096)throw unsupportedTree;
 seen.add(value);
 const out=array?new Array(value.length):{};
 for(const key of Reflect.ownKeys(value)){
  if(array&&key==='length')continue;
  if(typeof key!=='string'||key==='__proto__'||Object.hasOwn(Object.prototype,key)||
   (array&&Object.hasOwn(Array.prototype,key))||++budget.keys>4096)throw unsupportedTree;
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  if(!descriptor?.enumerable||!Object.hasOwn(descriptor,'value'))throw unsupportedTree;
  out[key]=clonePrivateTree(descriptor.value,seen,budget,depth+1);
 }
 return out;
}
function tryPrivateDraft(actor){
 // Reject references into the detached agenda (or to the original root).
 // If an internal transition introduces an alias, fall back on the entire
 // actor, not a masked native clone that could split that alias.
 const seen=new Set([actor,actor.week,...actor.week]);
 try{
  return clonePrivateTree({...actor,week:null},seen,{nodes:0,keys:0});
 }catch(error){
  if(error!==unsupportedTree)throw error;
  return null;
 }
}
// Internal helper; the caller must keep the scope private until the public
// command commits or fails. Do not retain or expose any intermediate actor.
// The engine never mutates a week under the allowlisted NPC commands.
export function createNpcDraftScope({freezeOwnedWeeks=false,reuseFrozenValidationWeeks=false}={}){
 const ownedWeeks=new WeakSet(),validatedWeeks=new WeakSet(),studentWeeks=new WeakMap(),immutableWeeks=new WeakSet();
 const eligibleWeek=week=>ownedWeeks.has(week)||immutableWeeks.has(week);
 let capacitySnapshot=null,rosterSnapshot=null;
 const scope=(actor,command,metrics=null)=>{
  if(!readOnlyWeekCommands.has(command?.type)){
   if(metrics)metrics.npcFullDraftClones++;
   return structuredClone(actor);
  }
  if(ownedWeeks.has(actor.week)){
   // Replace rather than remove/reinsert the property so the canonical
   // serialized key order and exact full-result digests stay unchanged.
   const draft=tryPrivateDraft(actor);
   if(draft!==null){
    if(metrics){metrics.npcDetachedWeekDraftClones++;metrics.npcGuardedDraftClones++;}
    draft.week=actor.week;return draft;
   }
   if(metrics)metrics.npcGuardedDraftFallbacks++;
   // Preserve native aliases and unusual values, including an alias into
   // the week, by cloning the complete actor in the existing path below.
  }
  if(metrics)metrics.npcFullDraftClones++;
  const draft=structuredClone(actor);
  if(detachableWeek(draft)){
   // The experimental hybrid registry may keep a private scope across
   // committed social boundaries. Freeze only its detached ordinary week,
   // so even accidental internal mutation cannot invalidate the cache.
   // Native public projections remain detached and mutable.
   if(freezeOwnedWeeks){for(const day of draft.week)Object.freeze(day);Object.freeze(draft.week);}
   ownedWeeks.add(draft.week);
  }
  return draft;
 };
 // Only detached, ordinary, non-aliased weeks are eligible. The private
 // scope never escapes the transaction; all eligible commands preserve weeks.
 scope.validateWeek=(week,validate,metrics=null)=>{
  if(reuseFrozenValidationWeeks&&!eligibleWeek(week)&&immutableDenseWeek(week))immutableWeeks.add(week);
  if(eligibleWeek(week)&&validatedWeeks.has(week)){
   if(metrics)metrics.npcDenseWeekCacheHits++;
   return true;
  }
  if(metrics)metrics.npcDenseWeekChecks++;
  const valid=validate(week);
  if(valid&&eligibleWeek(week))validatedWeeks.add(week);
  return valid;
 };
 // The expected reference must be the same frozen canonical template;
 // mutable legacy identity templates deliberately miss this cache.
 scope.validateStudentWeek=(week,expected,validate,metrics=null)=>{
  const eligible=eligibleWeek(week)&&Object.isFrozen(expected);
  if(eligible&&studentWeeks.get(week)===expected){
   if(metrics)metrics.npcStudentWeekCacheHits++;
   return true;
  }
  if(metrics)metrics.npcStudentWeekChecks++;
  const valid=validate(week,expected);
  if(valid&&eligible)studentWeeks.set(week,expected);
  return valid;
 };
 // Cache a successful static district roster check only within this scope.
 // Frozen ordinary catalogue records can be compared by reference. For
 // legacy mutable records compare their current own data values and presence
 // on every visit; exotic/inherited/accessor records use the original check.
 // Capacities and residential lookup tables are immutable in district.mjs.
 scope.validateRoster=(identities,metrics=null)=>{
  const ordinary=ordinaryRosterPrototype();
  if(ordinary&&rosterSnapshot&&identities.length===rosterSnapshot.length&&
   identities.every((identity,i)=>{
    const prev=rosterSnapshot[i];
    return identity===prev.identity&&(prev.immutable||sameRosterKey(rosterKey(identity),prev.key));
   })){
   if(metrics)metrics.npcRosterCacheHits++;
   return;
  }
  rosterSnapshot=null;
  if(metrics)metrics.npcRosterChecks++;
  // Capture before the check. No failed check or unsupported object becomes
  // a cache entry. The accepted keys contain only ordinary primitive data.
  const snapshot=ordinary?identities.map(identity=>{
   const key=rosterKey(identity);
   return key===null?null:{identity,key,immutable:Object.isFrozen(identity)};
  }):null;
  validateDistrictRoster(identities);
  if(snapshot&&snapshot.every(Boolean))rosterSnapshot=snapshot;
 };
 // Capacity depends only on ordered membership, workplace, and week.
 // Limits are immutable in the current district catalogue. Any unowned
 // week prevents reuse of the entire result, not just its contribution.
 scope.validateWorkCapacity=(actors,validate,metrics=null)=>{
  const entries=Object.entries(actors);
  const eligible=entries.every(([,actor])=>eligibleWeek(actor.week));
  if(eligible&&capacitySnapshot&&entries.length===capacitySnapshot.length&&
   entries.every(([id,actor],i)=>{const prev=capacitySnapshot[i];return id===prev.id&&actor.week===prev.week&&actor.workplace===prev.workplace;})){
   if(metrics)metrics.npcWorkCapacityCacheHits++;
   return;
  }
  if(metrics)metrics.npcWorkCapacityChecks++;
  validate(actors);
  capacitySnapshot=eligible?entries.map(([id,actor])=>({id,week:actor.week,workplace:actor.workplace})):null;
 };
 return scope;
}

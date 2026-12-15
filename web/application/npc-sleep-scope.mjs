// #38 M3b1: experimental two-slice remote sleep materialization.
// The ordinary engine is still the default. This private scope can hold a
// provisional sleeper view for ONE social interval. Only audited readers
// (static place/activity, validated bounds, no leisure or conversation)
// may see that view. No provisional actor may escape the public command.
import {nextBoundary,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {npcActor,replaceNpcActor} from './minute-population.mjs';

const interval=15;
const check=(ok,message)=>{if(!ok)throw new Error('NPC_SLEEP_SCOPE:'+message);};
const sleepFields=Object.freeze(Object.entries({label:'Dormir',place:'home',energy:10,stress:-3}));
const inheritedEffects=Object.freeze(['incomeCents','costCents','skill','satiety','hydration','hygiene']);
function ordinaryExactSleep(catalog){
 const value=catalog.sleep;
 if(!value||Object.getPrototypeOf(value)!==Object.prototype||
  Reflect.ownKeys(value).length!==sleepFields.length)return false;
 for(const [key,expected] of sleepFields){
  const d=Object.getOwnPropertyDescriptor(value,key);
  if(!d?.enumerable||!Object.hasOwn(d,'value')||d.value!==expected)return false;
 }
 for(const key of inheritedEffects)if(key in Object.prototype)return false;
 return true;
}
function sameFields(value,lease){
 if(!value||Object.keys(value).length!==lease.keys.length+1)return false;
 for(const key of lease.keys)
  if(!Object.hasOwn(value,key)||!Object.is(value[key],lease.anchor[key]))return false;
 return true;
}
function sameView(actor,lease){
 return actor?.timeline.minute===lease.middle&&actor.timeline.activity===lease.anchor.timeline.activity&&sameFields(actor,lease);
}
// The packed record is the exact source of npcActor's unpacked view.
// Inspect it directly instead of constructing a second actor at every
// world validation. Require the same own keys, fields, activity and time.
function sameRecord(record,minute,lease){
 return minute===lease.middle&&record&&Object.hasOwn(record,'activity')&&
  record.activity===lease.anchor.timeline.activity&&sameFields(record,lease);
}
// First clone and normal transitions already detached the graph. The draft
// scope additionally checks the full ordinary nonaliased graph before we
// create a lease. Only exact NPC profile data and ordinary sleep qualify.
function eligible(actor,command,remote,end,catalog,canDefer){
 const {minute:from,activity:a}=actor.timeline;
 if(!remote||command?.type!=='routine.advance'||command.minutes!==interval||from%interval!==0||
  actor.place===null||actor.food!==null||actor.event!==null||actor.modules?.learning!==true||actor.modules.events!==false||
  a?.id!=='sleep'||a.practicePercent!==0||Reflect.ownKeys(a).length!==4||
  !['id','start','end','practicePercent'].every(k=>Object.hasOwn(a,k)))return false;
 const deadline=Math.min(a.end,nextBoundary(from,MINUTES_PER_DAY)??end,end);
 // Most sleepers are in their last part of the current scheduled hour.
 // Check the cheap deadline first, before catalogue and graph guards.
 return from+2*interval<deadline&&ordinaryExactSleep(catalog)&&canDefer(actor);
}
function exactSleepResult(result,elapsed,minute){
 check(result.ok&&result.code==='OK'&&result.elapsed===elapsed&&!result.completed&&result.state.timeline.minute===minute,'materialization result');
 check(result.state.timeline.activity?.id==='sleep'&&result.paid===0&&result.practice===0&&
  result.activityMinutes.sleep===elapsed&&Object.keys(result.activityMinutes).length===1&&
  result.receipts.length===0&&result.decisions.length===0&&result.foodMovements.length===0&&
  !result.secondaryMinutes&&!result.automaticWaterMinutes&&
  Object.values(result.travelMeters).every(n=>n===0)&&Object.values(result.transitMinutes).every(n=>n===0),'materialization effects');
 return result.state;
}
function sleepSlice(state,elapsed){
 return {ok:true,code:'OK',state,elapsed,paid:0,practice:0,completed:false,receipts:[],
  activityMinutes:{sleep:elapsed},decisions:[],foodMovements:[],
  travelMeters:{walk:0,bike:0,car:0,bus:0},transitMinutes:{walk:0,wait:0,ride:0}};
}
export function createNpcSleepScope({catalog,end,canDefer,execute,metrics}){
 const leases=new Map();
 function call(actor,command,remote){
  metrics.actualActorCalls++;
  return execute(actor,command,remote);
 }
 function materialize(id,actor,combined){
  const lease=leases.get(id);
  check(lease&&sameView(actor,lease)&&ordinaryExactSleep(catalog),'stale lease');
  const elapsed=combined?2*interval:interval;
  const r=call(lease.anchor,{type:'routine.advance',minutes:elapsed},true);
  const state=exactSleepResult(r,elapsed,lease.anchor.timeline.minute+elapsed);
  check(state.timeline.activity.start===lease.anchor.timeline.activity.start&&
   state.timeline.activity.end===lease.anchor.timeline.activity.end&&state.place===lease.anchor.place&&
   state.moneyCents===lease.anchor.moneyCents,'changed protected sleep');
  leases.delete(id);
  if(combined)metrics.batches++;else metrics.flushes++;
  return state;
 }
 return Object.freeze({
  get pending(){return leases.size;},
  advance(actor,command,id,remote){
   metrics.populationRequests++;
   if(leases.has(id)){
    const combined=remote&&command?.type==='routine.advance'&&command.minutes===interval;
    const exact=materialize(id,actor,combined);
    if(combined)return sleepSlice(exact,interval);
    // A changed LOD or partial world slice must start from exact data.
    return call(exact,command,remote);
   }
   if(!eligible(actor,command,remote,end,catalog,canDefer))return call(actor,command,remote);
   const middle=actor.timeline.minute+interval;
   leases.set(id,{anchor:actor,middle,keys:Object.keys(actor).filter(key=>key!=='timeline')});
   metrics.starts++;metrics.peakPending=Math.max(metrics.peakPending,leases.size);
   // Time-dependent needs/skills/idle remain at the validated anchor.
   // Static fields and the still-active exclusive sleep are exact.
   return sleepSlice({...actor,timeline:{...actor.timeline,minute:middle}},interval);
  },
  assertPrivateWorld(world){
   for(const [id,lease] of leases)
    check(sameRecord(world.population?.actors[id],world.timeline.minute,lease),'unexpected private view');
  },
  flushWorld(world){
   if(!leases.size)return world;
   let population=world.population;
   for(const id of [...leases.keys()]){
    const actor=npcActor({...world,population},id);
    const exact=materialize(id,actor,false);
    population=replaceNpcActor(population,id,exact);
   }
   return {...world,population};
  }
 });
}

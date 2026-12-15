// #38 M3b1: experimental two-slice remote sleep materialization.
// The ordinary engine is still the default. This private scope can hold a
// provisional sleeper view for ONE social interval. Only audited readers
// (static place/activity, validated bounds, no leisure or conversation)
// may see that view. No provisional actor may escape the public command.
import {nextBoundary,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {npcActor,replaceNpcActor} from './minute-population.mjs';

const interval=15;
const check=(ok,message)=>{if(!ok)throw new Error('NPC_SLEEP_SCOPE:'+message);};
const sleepFields=Object.freeze({label:'Dormir',place:'home',energy:10,stress:-3});
function ordinaryExactSleep(catalog){
 const value=catalog.sleep;
 if(!value||Object.getPrototypeOf(value)!==Object.prototype||
  Reflect.ownKeys(value).length!==Object.keys(sleepFields).length)return false;
 return Object.entries(sleepFields).every(([key,expected])=>{
  const d=Object.getOwnPropertyDescriptor(value,key);
  return d?.enumerable&&Object.hasOwn(d,'value')&&d.value===expected;
 })&&['incomeCents','costCents','skill','satiety','hydration','hygiene'].every(key=>!(key in Object.prototype));
}
function sameView(actor,lease){
 const a=lease.anchor;
 return actor.timeline.minute===lease.middle&&actor.timeline.activity===a.timeline.activity&&
  Object.keys(actor).length===Object.keys(a).length&&
  Object.keys(a).every(key=>key==='timeline'||Object.hasOwn(actor,key)&&Object.is(actor[key],a[key]));
}
// First clone and normal transitions already detached the graph. The draft
// scope additionally checks the full ordinary nonaliased graph before we
// create a lease. Only exact NPC profile data and ordinary sleep qualify.
function eligible(actor,command,remote,end,catalog,canDefer){
 const {minute:from,activity:a}=actor.timeline;
 if(!remote||command?.type!=='routine.advance'||command.minutes!==interval||from%interval!==0||
  actor.place===null||actor.food!==null||actor.event!==null||actor.modules?.learning!==true||actor.modules.events!==false||
  a?.id!=='sleep'||a.practicePercent!==0||Reflect.ownKeys(a).length!==4||
  !['id','start','end','practicePercent'].every(k=>Object.hasOwn(a,k))||
  !ordinaryExactSleep(catalog))return false;
 const deadline=Math.min(a.end,nextBoundary(from,MINUTES_PER_DAY)??end,end);
 return from+2*interval<deadline&&canDefer(actor);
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
   leases.set(id,{anchor:actor,middle});
   metrics.starts++;metrics.peakPending=Math.max(metrics.peakPending,leases.size);
   // Time-dependent needs/skills/idle remain at the validated anchor.
   // Static fields and the still-active exclusive sleep are exact.
   return sleepSlice({...actor,timeline:{...actor.timeline,minute:middle}},interval);
  },
  assertPrivateWorld(world){
   for(const [id,lease] of leases)check(sameView(npcActor(world,id),lease),'unexpected private view');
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

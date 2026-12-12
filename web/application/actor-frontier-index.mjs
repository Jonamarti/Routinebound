// #38 M2: diagnostic projection only. No actor execution, no persisted
// clock or deadline. The authoritative engine still owns every transaction.
import {validMinute,nextBoundary,MINUTES_PER_DAY} from '../domain/clock.mjs';
import {npcDetailPlan} from './npc-detail.mjs';
import {npcActor} from './minute-population.mjs';
import {exactActorHorizon} from './actor-event-horizon.mjs';
import {EventQueue} from './event-queue.mjs';

const order=(a,b)=>a.minute-b.minute||(a.id<b.id?-1:a.id>b.id?1:0);
function window(from,until){
 if(!validMinute(from)||!validMinute(until)||until<from)throw new RangeError('INVALID_ACTOR_FRONTIER_WINDOW');
}
function frontier(minute,mode,kind,activityId,reasons){
 return Object.freeze({minute,mode,kind,activityId,reasons:Object.freeze(reasons)});
}
// Input is a canonical, already validated actor at a committed world minute.
// The caller supplies the same catalog as the minute engine. Do not extrapolate
// past the existing exact-span whitelist or speculate about the next agenda.
export function projectNpcFrontier(actor,until,catalog,{automaticHydration=false,remote=false}={}){
 const {minute:from,activity:active}=actor.timeline;
 window(from,until);
 if(from===until)return null;
 if(actor.event)return frontier(from,'blocked',null,active?.id??null,['incident']);
 if(!active)return frontier(from,'replan',null,null,['agenda']);
 const descriptor=catalog[active.id];
 // Dynamic food and vehicle descriptors are never widened into a new exact
 // kind. The current population is pedestrian; other actions fall back.
 const span=descriptor?exactActorHorizon(actor,descriptor,until,{automaticHydration,remote}):null;
 if(!span)return frontier(from+1,'minute',null,active.id,['detailed']);
 const {kind,to}=span,day=nextBoundary(from,MINUTES_PER_DAY),reasons=[];
 if(to===active.end)reasons.push(kind==='walk'?'arrival':'activity.end');
 if(to===day)reasons.push('day');
 if(to===until)reasons.push('window');
 if(!reasons.length)reasons.push('hydration.recheck');
 return frontier(to,'exact',kind,active.id,reasons);
}

// An observer owns its own indexed heap, never a world or mutable actor.
// refresh only reads committed state and replaces obsolete predictions,
// including same-minute changes of agenda, reservation, policy or LOD.
// All projections are built before modifying the previous index.
export function createNpcFrontierIndex(catalog){
 const queue=new EventQueue(),entries=new Map();
 return Object.freeze({
  get size(){return queue.size;},
  next(){const event=queue.peek();return event?entries.get(event.key):null;},
  snapshot(){return [...entries.values()].sort(order);},
  refresh(state,until){
   const from=state.timeline.minute;window(from,until);
   const detail=npcDetailPlan(state),next=new Map();
   for(const [lod,ids] of [[0,detail.lod0],[1,detail.lod1]])for(const id of ids){
    const value=projectNpcFrontier(npcActor(state,id),until,catalog,
     {automaticHydration:state.automaticHydration===true,remote:lod===1});
    if(value)next.set(id,Object.freeze({id,lod,...value}));
   }
   const counts={inserted:0,replaced:0,removed:0,unchanged:0};
   for(const id of entries.keys())if(!next.has(id)){
    queue.cancel(id);entries.delete(id);counts.removed++;
   }
   for(const [id,value] of next){
    const previous=entries.get(id);
    if(previous&&JSON.stringify(previous)===JSON.stringify(value)){counts.unchanged++;continue;}
    if(previous)counts.replaced++;else counts.inserted++;
    queue.set(id,value.minute);entries.set(id,value);
   }
   return counts;
  }
 });
}

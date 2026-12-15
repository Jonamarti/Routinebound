// #38 H1: global chronological event calendar, independent of NPC LOD.
// Reuse the indexed heap. Priority orders ties, never moves an event into
// the past. No callbacks, mutable actor state or second persisted clock.
import {validMinute} from '../domain/clock.mjs';
import {EventQueue} from './event-queue.mjs';
export const hybridPhase=Object.freeze({settle:0,interrupt:1,decide:2,observe:3});
export const hybridUrgency=Object.freeze({high:0,normal:1,low:2});
const phaseValues=Object.values(hybridPhase),urgencyValues=Object.values(hybridUrgency);
const order=(a,b)=>a.minute-b.minute||a.phase-b.phase||a.urgency-b.urgency||(a.key<b.key?-1:a.key>b.key?1:0);
const string=s=>typeof s==='string'&&s.length>0&&s.length<=256;
const check=(ok,code)=>{if(!ok)throw new RangeError(code);};
export function createHybridEventCalendar(from){
 check(validMinute(from),'INVALID_HYBRID_TIME');
 let minute=from,last=null;
 const queue=new EventQueue(),events=new Map();
 return Object.freeze({
  get minute(){return minute;},
  get size(){return queue.size;},
  peek(){const e=queue.peek();return e?events.get(e.key):null;},
  snapshot(){return [...events.values()].sort(order);},
  schedule({key,minute:at,phase=hybridPhase.decide,urgency=hybridUrgency.normal,actorId,kind}){
   check(string(key)&&string(actorId)&&string(kind)&&validMinute(at)&&at>=minute&&
    phaseValues.includes(phase)&&urgencyValues.includes(urgency),'INVALID_HYBRID_EVENT');
   const event=Object.freeze({key,minute:at,phase,urgency,actorId,kind});
   // A handler may add future work at this minute, but cannot undo a
   // phase/priority/tie that has already been processed.
   check(!last||at!==last.minute||order(event,last)>0,'HYBRID_EVENT_CAUSAL_ORDER');
   queue.set(key,at,phase*urgencyValues.length+urgency);events.set(key,event);
   return event;
  },
  cancel(key){if(!queue.cancel(key))return false;events.delete(key);return true;},
  takeNext(until){
   check(validMinute(until)&&until>=minute,'INVALID_HYBRID_WINDOW');
   const head=queue.peek();
   if(!head||head.minute>until){
    if(until>minute){minute=until;last=null;}
    return null;
   }
   queue.pop();const event=events.get(head.key);events.delete(head.key);
   minute=event.minute;last=event;return event;
  }
 });
}

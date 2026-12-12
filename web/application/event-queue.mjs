// #38 M1: transaction-local indexed min-heap. It stores only immutable
// derived deadlines, not actors, callbacks, RNG, or another world clock.
import {validMinute} from '../domain/clock.mjs';

const before=(a,b)=>a.minute!==b.minute?a.minute<b.minute:
 a.phase!==b.phase?a.phase<b.phase:a.key<b.key;
export class EventQueue{
 #heap=[];
 #index=new Map();
 get size(){return this.#heap.length;}
 peek(){return this.#heap[0]??null;}
 #swap(a,b){
  const h=this.#heap;
  [h[a],h[b]]=[h[b],h[a]];
  this.#index.set(h[a].key,a);this.#index.set(h[b].key,b);
 }
 #up(i){
  while(i>0){
   const p=Math.floor((i-1)/2);
   if(!before(this.#heap[i],this.#heap[p]))break;
   this.#swap(i,p);i=p;
  }
 }
 #down(i){
  const h=this.#heap;
  while(true){
   let child=2*i+1;
   if(child>=h.length)break;
   if(child+1<h.length&&before(h[child+1],h[child]))child++;
   if(!before(h[child],h[i]))break;
   this.#swap(i,child);i=child;
  }
 }
 #repair(i){
  if(i>0&&before(this.#heap[i],this.#heap[Math.floor((i-1)/2)]))this.#up(i);
  else this.#down(i);
 }
 set(key,minute,phase=0){
  if(typeof key!=='string'||!key.length||!validMinute(minute)||!Number.isSafeInteger(phase)||phase<0)
   throw new RangeError('INVALID_EVENT_DEADLINE');
  const event=Object.freeze({key,minute,phase}),i=this.#index.get(key);
  if(i===undefined){
   this.#index.set(key,this.#heap.length);this.#heap.push(event);this.#up(this.#heap.length-1);
  }else{
   // Replace by key, not lazy tombstones: cancelled/replanned events
   // cannot fire or accumulate when a distant actor changes its agenda.
   this.#heap[i]=event;this.#repair(i);
  }
  return event;
 }
 cancel(key){
  const i=this.#index.get(key);
  if(i===undefined)return false;
  const last=this.#heap.pop();
  this.#index.delete(key);
  if(i<this.#heap.length){
   this.#heap[i]=last;this.#index.set(last.key,i);this.#repair(i);
  }
  return true;
 }
 pop(){
  const event=this.peek();
  if(event)this.cancel(event.key);
  return event;
 }
}

// First integration: the existing periodic consent/social scan and public
// command end. Never introduce extra materialization points in this cut.
// At a tie, settle actor/world state first, then evaluate social consent,
// then finish the command (the same causal order as the old loop).
export function createWorldBoundaryPlan(from,end,nextSocialBoundary){
 if(!validMinute(from)||!validMinute(end)||end<=from||typeof nextSocialBoundary!=='function')
  throw new RangeError('INVALID_WORLD_BOUNDARY');
 const queue=new EventQueue();
 let cursor=from;
 function scheduleSocial(minute){
  const next=nextSocialBoundary(minute);
  if(next===null)return;
  if(!validMinute(next)||next<=minute)throw new RangeError('INVALID_SOCIAL_BOUNDARY');
  if(next<=end)queue.set('world.social',next,0);
 }
 queue.set('command.end',end,1);scheduleSocial(from);
 return Object.freeze({
  get nextMinute(){return queue.peek()?.minute??null;},
  // Called only after the canonical transaction actually commits time.
  // An early return does not consume any future deadline.
  reconcile(minute){
   const next=queue.peek()?.minute;
   if(!validMinute(minute)||next===undefined||minute<cursor||minute>next)
    throw new RangeError('UNRECONCILED_WORLD_BOUNDARY');
   cursor=minute;
   let social=false;
   while(queue.peek()?.minute===minute){
    const event=queue.pop();
    if(event.key==='world.social'){social=true;scheduleSocial(minute);}
   }
   return social;
  }
 });
}

// Deterministic bounded local matching, independent of the actor engine.
// Inputs already passed physical availability and urgent-care checks.
import {npcPairKey} from './npc-social-state.mjs';
export const localMatchingRules=Object.freeze({partnerChecks:8,actorCooldown:60});
function queue(items){return {items,head:0};}
function take(q){return q.head<q.items.length?q.items[q.head++]:null;}
function rotate(items,offset){
 if(!items.length)return items;
 const n=offset%items.length;return [...items.slice(n),...items.slice(0,n)];
}
export function matchLocalNpcCandidates(candidates,{minute,interval=15,pairCooldown=1440,histories=new Map(),lastContacts=new Map(),preferredDuration=10,minimumDuration=5}){
 const groups=new Map(),sessions=[];let candidateChecks=0,eligible=0;
 for(const c of candidates){
  if(c.availableMinutes<minimumDuration||minute-(lastContacts.get(c.id)??-Infinity)<localMatchingRules.actorCooldown)continue;
  const g=groups.get(c.location)??[];g.push(c);groups.set(c.location,g);eligible++;
 }
 // Stable ordering, rotated each boundary; no random calls or global
 // pair enumeration. Each initiator tries at most 8 partners in each
 // of two queues. Rejected partners remain available for other actors.
 const epoch=Math.floor(minute/interval);
 for(const [,group] of [...groups.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0)){
  const ordered=group.sort((a,b)=>a.order-b.order||(a.id<b.id?-1:a.id>b.id?1:0));
  const social=queue(rotate(ordered.filter(c=>c.social),epoch)),free=queue(rotate(ordered.filter(c=>!c.social),epoch));
  const findPartner=(q,c)=>{
   const deferred=[];let selected=null;
   for(let i=0;i<localMatchingRules.partnerChecks;i++){
    const other=take(q);if(!other)break;
    candidateChecks++;
    const history=histories.get(npcPairKey(c.id,other.id));
    if(c.id!==other.id&&minute-(history?.lastMinute??-Infinity)>=pairCooldown){selected=other;break;}
    deferred.push(other);
   }
   q.items.push(...deferred);return selected;
  };
  for(let initiator=take(social);initiator;initiator=take(social)){
   const partner=findPartner(social,initiator)??findPartner(free,initiator);
   if(!partner){free.items.push(initiator);continue;}
   const available=Math.min(initiator.availableMinutes,partner.availableMinutes);
   const duration=available>=preferredDuration?preferredDuration:minimumDuration;
   const ids=[initiator,partner].sort((a,b)=>a.order-b.order||(a.id<b.id?-1:1)).map(c=>c.id);
   sessions.push({participants:ids,start:minute,end:minute+duration,place:initiator.place});
  }
 }
 return {sessions,candidateChecks,eligible,groups:groups.size};
}

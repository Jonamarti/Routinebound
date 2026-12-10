// Sparse NPC pair state; the two-actor v1 save shape is retained until expansion.
export const legacyNpcPair=Object.freeze(['m','f']);
export function npcPairKey(a,b){
 return JSON.stringify([a,b].sort());
}
export const npcSocialSessions=p=>!p?[]:p.version===1?(p.active?[p.active]:[]):Object.values(p.active);
export function npcSocialHistories(p){
 if(!p)return [];
 if(p.version===1)return p.history?[{participants:[...legacyNpcPair],...p.history}]:[];
 return Object.values(p.history);
}
export function upgradeNpcSocial(p){
 if(!p||p.version===2)return p;
 const key=npcPairKey(...legacyNpcPair);
 return {...p,version:2,active:p.active?{[key]:p.active}:{},
  history:p.history?{[key]:{participants:[...legacyNpcPair],...p.history}}:{}};
}
export function npcHistoryMap(p){
 return new Map(npcSocialHistories(p).map(h=>[npcPairKey(...h.participants),h]));
}
export function npcLastContactMap(p){
 const last=new Map();
 for(const h of npcSocialHistories(p))for(const id of h.participants)last.set(id,Math.max(last.get(id)??-Infinity,h.lastMinute));
 return last;
}

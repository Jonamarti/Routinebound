// #38 E / #39 E: persistent identity is separate from the player's knowledge.
// Extra identities belong to the granular prototype, not the legacy hourly UI.
import {world} from '../world.mjs';
export const strangerIds=Object.freeze(['n1','n2']);
const strangers=Object.freeze([
 Object.freeze({id:'n1',name:'Iker',age:28,home:'b01-3',job:'Dependiente',interest:'Senderismo',appearance:'Persona con chaqueta azul',response:'steady'}),
 Object.freeze({id:'n2',name:'Nora',age:23,home:'b01-4',job:'Estudiante',interest:'Judo',appearance:'Persona con mochila verde',response:'reserved'})
]);
export const identityDiscoveryMinutes=Object.freeze({name:5,job:15,interest:30});
export const isStranger=id=>strangerIds.includes(id);
export function npcIdentity(id){return world.npcs.find(n=>n.id===id)??strangers.find(n=>n.id===id)??null;}
export function playerKnowledge(state,id){
 const n=npcIdentity(id);
 if(!n||id==='p')return null;
 if(!isStranger(id))return {id,name:n.name,age:n.age,job:n.job};
 if(!state.population?.actors[id])return null;
 const minutes=state.encounters?.history[id]?.minutes??0,k=identityDiscoveryMinutes;
 if(minutes<k.name)return null;
 return {id,name:n.name,...(minutes>=k.job?{job:n.job}:{}),...(minutes>=k.interest?{interest:n.interest}:{})};
}
// Caller must establish perception before using a stranger's visual
// description. No name before discovery, even during an active encounter.
export function perceivedNpcName(state,id){
 return playerKnowledge(state,id)?.name??npcIdentity(id)?.appearance??'Persona desconocida';
}

import {rewardLearning} from './learning.mjs';
import {economyRules,canAfford,settleOpportunity,formatEuros} from './economy.mjs';
const definitions=Object.freeze({project:Object.freeze({skill:'coding',threshold:5,message:'Sara propone colaborar en una aplicación.'}),dojo:Object.freeze({skill:'judo',threshold:5,message:'El entrenador ofrece una sesión especial.'})});
export const eventIds=Object.freeze(Object.keys(definitions));
export function discoverEvent(s,skill,note){for(const [id,d] of Object.entries(definitions)){if(skill===d.skill&&s.skills[d.skill]>=d.threshold&&!s.seen.includes(id)){s.event=id;s.seen.push(id);note(s,d.message);return}}}
export function resolveEvent(state,accept,note){if(!state.event||accept&&!canAfford(state.moneyCents,economyRules.opportunityCost))return state;const s=structuredClone(state);const d=definitions[s.event];if(!d)throw Error('Evento desconocido');if(accept){s.moneyCents=settleOpportunity(s.moneyCents,s.event,true).balance;rewardLearning(s,d.skill,3);note(s,'Aceptaste la oportunidad: '+formatEuros(economyRules.opportunityCost)+' € invertidos.')}else note(s,'Oportunidad rechazada.');s.event=null;return s}

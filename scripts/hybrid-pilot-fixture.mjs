// Explicit deterministic QA scenario only. Never imported by the game UI.
import {executeMinuteCommand,validateMinuteGame} from '../web/application/minute-engine.mjs';
import {createPlayableMinuteGame} from '../web/application/playable-minute-game.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const run=(s,c)=>{const r=executeMinuteCommand(s,c);if(!r.ok)throw Error(r.code);return r.state;};
export function pilotEncounterFixture(){
 let s=createPlayableMinuteGame({profile:'learning',walking:true,population:true,place:'park',minute:1200,week:weekOf('rest')});
 s=run(s,{type:'neighborhood.enable'});
 for(const n of Object.values(s.population.actors)){
  n.place='park';n.mobility.position={node:'park'};n.week=weekOf('rest');
 }
 s=run(s,{type:'npcSocial.configure',enabled:true});
 validateMinuteGame(s);return s;
}

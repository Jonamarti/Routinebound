// Small reproducible demonstration of the integrated minute engine.
import {createMinuteGame,executeMinuteCommand} from '../web/application/minute-engine.mjs';
import {readMinuteNeeds} from '../web/domain/minute-needs.mjs';
function command(state,cmd){
 const result=executeMinuteCommand(state,cmd);
 if(!result.ok)throw Error(result.code+': '+result.error);
 return result;
}
const fixtures=[
 {name:'paid-shift',place:'work',id:'work',duration:480,practicePercent:75},
 {name:'focused-training',place:'gym',id:'train',duration:90,practicePercent:100},
 {name:'distracted-training',place:'gym',id:'train',duration:90,practicePercent:50},
 {name:'drink',place:'home',id:'water',duration:1,practicePercent:0}
];
const reports=fixtures.map(({name,place,id,duration,practicePercent})=>{
 const start=createMinuteGame({place,profile:'learning'});
 const active=command(start,{type:'activity.start',id,duration,practicePercent}).state;
 const r=command(active,{type:'advance',minutes:duration});
 return {name,elapsed:r.elapsed,paid:r.paid,practice:r.practice,
  moneyDeltaCents:(BigInt(r.state.moneyCents)-BigInt(start.moneyCents)).toString(),
  needs:readMinuteNeeds(r.state.needs),skills:r.state.skills,completed:r.completed};
});
console.log(JSON.stringify(reports,null,2));

// #123 D: the public minute game uses monthly wages from its first tick.
// Keep the immediate-income engine fixture available to QA/headless
// reference comparisons only. No migration or retroactive wages.
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from './minute-engine.mjs';
export function createPlayableMinuteGame(options={}){
 const seed=createMinuteGame(options);
 const result=executeMinuteCommand(seed,{type:'payroll.monthly.enable',payDay:1});
 if(!result.ok)throw Object.assign(new Error(result.error??result.code),{code:result.code});
 return result.state;
}
export function loadPlayableMinuteGame(raw){
 const s=loadMinuteGame(raw);
 if(!s.monthlyPayroll)throw Object.assign(new Error('MONTHLY_PAYROLL_REQUIRED'),{code:'MONTHLY_PAYROLL_REQUIRED'});
 return s;
}

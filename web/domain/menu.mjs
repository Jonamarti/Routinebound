// Weekly food preferences and actual ingredient expenditure. Simulation hour 0
// is Tuesday 1 January 2030; weeks start Monday, matching the routine editor.
import {validMoney,checkedAdd} from './economy.mjs';
import {dayIndex} from './routines.mjs';

const modes=['manual','automatic'];
const keys=['version','mode','budgetCents','dailyTargets','weekIndex','spentCents'];
const nonnegative=x=>validMoney(x)&&BigInt(x)>=0n;
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
function requireValue(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
export function menuWeek(hour){
 requireValue(int(hour,0,100_000_000),'INVALID_MENU_HOUR');
 return Math.floor((hour+24)/168);
}
function validatePreferences(config){
 requireValue(config&&modes.includes(config.mode),'INVALID_MENU_MODE');
 requireValue(nonnegative(config.budgetCents),'INVALID_MENU_BUDGET');
 requireValue(Array.isArray(config.dailyTargets)&&config.dailyTargets.length===7&&
  Array.from(config.dailyTargets).every(n=>int(n,1,4)),'INVALID_MENU_TARGETS');
}
export function validateMenu(menu,hour){
 requireValue(menu&&typeof menu==='object'&&Object.keys(menu).length===keys.length&&
  keys.every(k=>Object.hasOwn(menu,k))&&menu.version===1,'INVALID_MENU_SCHEMA');
 validatePreferences(menu);
 requireValue(menu.weekIndex===menuWeek(hour)&&nonnegative(menu.spentCents),'INVALID_MENU_ACCOUNT');
 return true;
}
// An existing ledger is preserved across mode/budget/target changes. Before
// first configuration historical spending is unknown; tracking starts here.
export function configureMenu(previous,config,hour){
 validatePreferences(config);
 const weekIndex=menuWeek(hour);
 if(previous!==undefined)validateMenu(previous,hour);
 return {version:1,mode:config.mode,budgetCents:config.budgetCents,
  dailyTargets:[...config.dailyTargets],weekIndex,spentCents:previous?.spentCents??'0'};
}
export function advanceMenu(menu,hour){
 validateMenu(menu,hour-1);
 const weekIndex=menuWeek(hour);
 return weekIndex===menu.weekIndex?{...menu,dailyTargets:[...menu.dailyTargets]}:
  {...menu,dailyTargets:[...menu.dailyTargets],weekIndex,spentCents:'0'};
}
export function recordMenuPurchase(menu,costCents,hour){
 validateMenu(menu,hour);
 requireValue(nonnegative(costCents),'INVALID_MENU_COST');
 return {...menu,dailyTargets:[...menu.dailyTargets],spentCents:checkedAdd(menu.spentCents,costCents)};
}
export function menuSummary(menu,hour){
 validateMenu(menu,hour);
 const remaining=BigInt(menu.budgetCents)-BigInt(menu.spentCents);
 return {...menu,dailyTargets:[...menu.dailyTargets],targetPortions:menu.dailyTargets[dayIndex(hour)],
  remainingCents:(remaining>0n?remaining:0n).toString()};
}

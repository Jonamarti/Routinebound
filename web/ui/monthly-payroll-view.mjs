// Display only the player's payroll facts already present in an opt-in save.
import {monthlyPayrollView} from '../domain/monthly-payroll.mjs';
import {economyRules,formatEuros} from '../domain/economy.mjs';
import {MINUTES_PER_DAY} from '../domain/clock.mjs';

const label=minute=>{
 if(minute===null)return 'Fuera del horizonte';
 const date=new Date(Date.UTC(2030,0,1)+minute*60000);
 return [String(date.getUTCDate()).padStart(2,'0'),String(date.getUTCMonth()+1).padStart(2,'0'),date.getUTCFullYear()].join('/')+' · 00:00';
};
const euros=cents=>formatEuros(cents)+' €';
export function mandatoryHousingBeforePayroll(player){
 if(!player.monthlyPayroll)return null;
 const due=monthlyPayrollView(player.monthlyPayroll).nextPayMinute;
 if(due===null)return null;
 const now=player.timeline.minute;
 // The wage boundary settles before the housing debit at the same midnight.
 const days=Math.max(0,Math.floor((due-1)/MINUTES_PER_DAY)-Math.floor(now/MINUTES_PER_DAY));
 const amount=BigInt(days)*BigInt(economyRules.dailyHousing);
 const remaining=amount-BigInt(player.moneyCents);
 return {due,days,amountCents:amount.toString(),shortfallCents:(remaining>0n?remaining:0n).toString()};
}
export function monthlyPayrollLines(player){
 if(!player.monthlyPayroll)return [];
 const p=monthlyPayrollView(player.monthlyPayroll);
 const lines=[
  'Salario devengado (no disponible): '+euros(p.pendingCents),
  'Próximo corte y cobro: '+label(p.nextPayMinute),
  'Última nómina: '+(p.lastReceipt?euros(p.lastReceipt.amountCents)+' · '+label(p.lastReceipt.payMinute):'Todavía no cobrada')
 ];
 const housing=mandatoryHousingBeforePayroll(player);
 if(housing){
  lines.push('Vivienda antes del cobro (sin comida ni transporte): '+euros(housing.amountCents));
  if(housing.shortfallCents!=='0')lines.push('Con el saldo actual faltan '+euros(housing.shortfallCents)+' para esos cargos de vivienda.');
 }
 return lines;
}

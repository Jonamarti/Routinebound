// Display only player-owned economic facts. The payroll kernel owns dates
// and the wallet remains the sole source of spendable funds.
import {monthlyPayrollView} from '../domain/monthly-payroll.mjs';
import {economyRules,formatEuros} from '../domain/economy.mjs';
import {MINUTES_PER_DAY} from '../domain/clock.mjs';
const dateLabel=minute=>{
 if(minute===null)return 'Fuera del horizonte';
 const d=new Date(Date.UTC(2030,0,1)+minute*60000);
 return String(d.getUTCDate()).padStart(2,'0')+'/'+String(d.getUTCMonth()+1).padStart(2,'0')+'/'+d.getUTCFullYear()+' · 00:00';
};
const euros=c=>formatEuros(c)+' €';
export function monthlyPayrollLines(player){
 if(!player.monthlyPayroll)return [];
 const p=monthlyPayrollView(player.monthlyPayroll),due=p.nextPayMinute;
 const lines=[
  'Salario devengado (no disponible): '+euros(p.pendingCents),
  'Próximo corte y cobro: '+dateLabel(due),
  'Última nómina: '+(p.lastReceipt?euros(p.lastReceipt.amountCents)+' · '+dateLabel(p.lastReceipt.payMinute):'Todavía no cobrada')
 ];
 if(due!==null){
  // At the due midnight payment precedes the housing charge. Count
  // only mandatory housing debits strictly BEFORE that payment.
  const days=Math.max(0,Math.floor((due-1)/MINUTES_PER_DAY)-Math.floor(player.timeline.minute/MINUTES_PER_DAY));
  const cost=BigInt(days)*BigInt(economyRules.dailyHousing);
  lines.push('Vivienda antes del cobro (sin comida ni transporte): '+euros(cost.toString()));
  const shortfall=cost-BigInt(player.moneyCents);
  if(shortfall>0n)lines.push('Aviso: faltan '+euros(shortfall.toString())+' para cubrir solo la vivienda hasta el cobro.');
 }
 return lines;
}

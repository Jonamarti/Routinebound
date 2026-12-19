// Display only the player's payroll facts already present in an opt-in save.
import {monthlyPayrollView} from '../domain/monthly-payroll.mjs';
import {formatEuros} from '../domain/economy.mjs';

const label=minute=>{
 if(minute===null)return 'Fuera del horizonte';
 const date=new Date(Date.UTC(2030,0,1)+minute*60000);
 return [String(date.getUTCDate()).padStart(2,'0'),String(date.getUTCMonth()+1).padStart(2,'0'),date.getUTCFullYear()].join('/')+' · 00:00';
};
const euros=cents=>formatEuros(cents)+' €';
export function monthlyPayrollLines(player){
 if(!player.monthlyPayroll)return [];
 const p=monthlyPayrollView(player.monthlyPayroll);
 return [
  'Salario devengado (no disponible): '+euros(p.pendingCents),
  'Próximo corte y cobro: '+label(p.nextPayMinute),
  'Última nómina: '+(p.lastReceipt?euros(p.lastReceipt.amountCents)+' · '+label(p.lastReceipt.payMinute):'Todavía no cobrada')
 ];
}

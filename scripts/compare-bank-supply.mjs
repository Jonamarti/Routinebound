import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const root=process.argv[2]??'reports', days=Number(process.argv[3]??35);
const get=donation=>JSON.parse(readFileSync(root+'/hybrid-500-stress-bank-supply'+donation+'.json'));
const base=get(60), high=get(120);
const comparable=({dailyDonationPortions:_,...other})=>other;
assert.deepEqual(comparable(base.bankRules),comparable(high.bankRules));
assert.deepEqual(base.stressed,high.stressed);
assert.deepEqual(Object.keys(base.actors),Object.keys(high.actors));
assert.equal(base.daily[0].totalCashCents,high.daily[0].totalCashCents);
const summary={days,npcs:500,arms:{}};
for(const [donation,r] of [[60,base],[120,high]]){
 assert.equal(r.sha,process.env.GITHUB_SHA);
 assert.equal(r.days,days);assert.equal(r.donation,donation);assert.equal(r.bankRules.dailyDonationPortions,donation);
 assert(r.complete);assert.deepEqual(r.errors,[]);
 const visited=new Set(), served=Object.fromEntries(r.stressed.map(id=>[id,0]));
 const stock=r.daily.slice(1).map((d,i)=>{
  const prior=r.daily[i].bank;
  assert.equal(d.bank.servedPreviousDay.length,d.bank.visits-prior.visits);
  for(const id of d.bank.servedPreviousDay){
   assert(Object.hasOwn(r.actors,id));visited.add(id);
   if(Object.hasOwn(served,id))served[id]++;
  }
  const closing=Object.fromEntries(Object.keys(prior.stock).map(p=>[p,prior.stock[p]-(d.bank.given[p]-prior.given[p])]));
  assert(Object.values(closing).every(n=>n>=0),'stock at end of service excludes midnight expiry and replenishment');
  return {day:i+1,openedWith:prior.stock,closedWith:closing,visits:d.bank.servedPreviousDay.length};
 });
 const npcs=r.intakeDays.flatMap(d=>d.rows.filter(x=>x.actorId!=='p'));
 const daysAroundPay=r.daily.filter(d=>[30,31,32].includes(d.day)).map(d=>({
  day:d.day,criticalHunger:d.criticalHunger,zeroHealth:d.zeroHealth,
  totalPaidCents:d.totalPaidCents,alex:d.player,
 }));
 summary.arms[donation]={visits:r.final.bank.visits,uniqueVisitors:visited.size,repeatVisits:r.final.bank.visits-visited.size,
  vulnerableVisitors:Object.values(served).filter(n=>n>0).length,
  vulnerableVisits:Object.values(served).reduce((a,b)=>a+b,0),
  npcDaysWithoutMeals:npcs.filter(x=>x.portions===0).length,
  stockLimitedDays:stock.filter(x=>Math.min(...Object.values(x.closedWith))<r.bankRules.packagePortions).length,
  daysAroundPay, stock};
}
writeFileSync(root+'/bank-supply-summary.json',JSON.stringify(summary,null,2)+'\n');
console.log('BANK_SUPPLY_SUMMARY '+JSON.stringify(summary));

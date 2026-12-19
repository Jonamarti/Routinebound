import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const dir=process.argv[2];assert(dir);
const rows={};
for(const aid of ['off','bank']){
 const file=join(dir,`food-aid-scale-500-${aid}`,`hybrid-500-default-${aid}.json`);
 const r=JSON.parse(readFileSync(file,'utf8'));
 assert.deepEqual([r.sha,r.mode,r.npcs,r.days,r.scenario,r.aid,r.complete,r.blockage],
  [process.env.GITHUB_SHA,'hybrid',500,35,'default',aid,true,null]);
 assert.deepEqual(r.errors,[]);
 assert.deepEqual(r.stressed,[]);
 assert.equal(r.daily.length,36);
 assert.equal(Object.keys(r.actors).length,501);
 r.daily.forEach((v,i)=>assert.equal(v.minute,1440*i));
 rows[aid]=r;
}
const {off,bank}=rows;
assert.equal(off.decisionPolicy,bank.decisionPolicy);
assert.deepEqual(Object.keys(off.actors).sort(),Object.keys(bank.actors).sort());
for(const [id,p] of Object.entries(off.actors))
 assert.equal(p.initialCents,bank.actors[id].initialCents,'unequal opening balances: '+id);
const basis=v=>{const {bank,npcFood,saveBytes,...rest}=v;return rest;};
assert.deepEqual(basis(off.daily[0]),basis(bank.daily[0]),'initial non-policy checkpoints differ');
const summarize=(r)=>{
 const points=r.daily.filter(v=>[0,14,30,31,32,35].includes(v.day))
  .map(({day,criticalHunger,zeroHealth,bank,npcFood,player,negativeBalances})=>
   ({day,criticalHunger,zeroHealth,bank,npcFood,player,negativeBalances}));
 const actors=Object.values(r.actors);
 return {points,anyHungerSample:actors.filter(v=>v.firstHunger!==null).length,
  anyZeroHealthSample:actors.filter(v=>v.firstZeroHealth!==null).length,
  alex:r.actors.p,
  playerBlockingAttempts:r.decisions.filter(v=>v.type==='food-block').length};
};
const comparison={sha:bank.sha,actors:501,off:summarize(off),bank:summarize(bank)};
writeFileSync(join(dir,'comparison.json'),JSON.stringify(comparison,null,2)+'\n');
console.log('FOOD_AID_500 '+JSON.stringify(comparison));

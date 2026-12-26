// Laboratory metadata for actual player meal portions. Never guess a legacy
// ingredient's origin or turn a received or cooked ingredient into intake.
const sources=new Set(['purchased','aid','unknown']);
const products=['rice','vegetables'];
const check=(ok)=>{if(!ok)throw Object.assign(new Error('FOOD_PROVENANCE'),{code:'FOOD_PROVENANCE'});};

export function portionOrigins(runs,from,quantity){
 const end=from+quantity,out=[];let cursor=0;
 for(const run of runs){
  const next=cursor+run.quantity,overlap=Math.min(end,next)-Math.max(from,cursor);
  if(overlap>0)out.push({...run,quantity:overlap});
  cursor=next;
  if(cursor>=end)break;
 }
 return out;
}

export function pairedMealOrigins(rice,vegetables,quantity){
 const runs=[];let ri=0,vi=0,r=rice[0]?.quantity??0,v=vegetables[0]?.quantity??0,left=quantity;
 while(left>0){
  const n=Math.min(r,v,left);
  check(n>0&&sources.has(rice[ri].origin)&&sources.has(vegetables[vi].origin));
  const composition={rice:rice[ri].origin,vegetables:vegetables[vi].origin};
  const prior=runs.at(-1);
  if(prior&&prior.rice===composition.rice&&prior.vegetables===composition.vegetables)prior.quantity+=n;
  else runs.push({quantity:n,...composition});
  r-=n;v-=n;left-=n;
  if(!r)r=rice[++ri]?.quantity??0;
  if(!v)v=vegetables[++vi]?.quantity??0;
 }
 return runs;
}

export function validateMealOrigins(food){
 if(!Object.hasOwn(food,'provenance'))return;
 check(food.provenance===1);
 const live={purchased:{rice:0,vegetables:0},aid:{rice:0,vegetables:0}};
 const add=(product,origin,quantity)=>{
  check(sources.has(origin));
  if(origin!=='unknown')live[origin][product]+=quantity;
 };
 for(const lot of food.lots){
  if(lot.container==='shop')continue;
  if(lot.product!=='meal'){add(lot.product,lot.origin,lot.quantity);continue;}
  check(Array.isArray(lot.origins)&&lot.origins.length>0&&lot.origins.length<=lot.quantity);
  let total=0;
  for(const run of lot.origins){
   check(run&&Number.isSafeInteger(run.quantity)&&run.quantity>0);
   total+=run.quantity;
   check(total<=lot.quantity);
   for(const p of products)add(p,run[p],run.quantity);
  }
  check(total===lot.quantity);
 }
 for(const p of products)check(live.purchased[p]<=food.bought[p]&&live.aid[p]<=(food.aidReceived?.[p]??0));
}

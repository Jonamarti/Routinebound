// Experimental QA transport only. No UI, storage or engine imports; never
// auto-replay a mutation whose worker acknowledgement was not observed.
export function createWorkerSession(connect,{timeoutMs=20000,schedule=setTimeout,cancel=clearTimeout}={}){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1)throw new RangeError('invalid worker timeout');
 let worker=null,epoch=0,sequence=0,waiting=null,closed=true,paused=false;
 function fail(error){
  if(waiting){const p=waiting;waiting=null;cancel(p.timer);p.reject(error);}
  const old=worker;worker=null;closed=true;epoch++;old?.terminate();
 }
 function attach(){
  if(worker)fail(Error('worker replaced'));
  worker=connect();
  closed=false;paused=false;
  const mine=++epoch;
  worker.addEventListener('message',({data})=>{
   if(mine!==epoch||!waiting||data?.id!==waiting.id)return;
   const p=waiting;waiting=null;cancel(p.timer);
   if(data.error){p.reject(Error(data.error));fail(Error('invalid worker session'));}
   else if(data.result&&typeof data.result==='object')p.resolve(data.result);
   else{p.reject(Error('malformed worker response'));fail(Error('invalid worker session'));}
  });
  const failed=()=>{if(mine===epoch)fail(Error('worker failed; load the last confirmed checkpoint'));};
  worker.addEventListener('error',failed);worker.addEventListener('messageerror',failed);
 }
 function send(op,value){
  if(closed)return Promise.reject(Error('worker unavailable'));
  if(waiting)return Promise.reject(Error('request already in flight'));
  if(paused&&op==='execute')return Promise.reject(Error('paused'));
  return new Promise((resolve,reject)=>{
   const id=++sequence;waiting={id,resolve,reject,timer:schedule(()=>{if(waiting?.id===id)fail(Error('worker response timeout; no retry'));},timeoutMs)};
   try{worker.postMessage({id,op,value});}catch(e){fail(e);}
  });
 }
 return Object.freeze({attach,send,pause(){paused=true;},resume(){paused=false;},close(){fail(Error('worker closed'));},state(){return {closed,paused,busy:waiting!==null};}});
}

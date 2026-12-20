import {MAX_MINUTE} from '../domain/clock.mjs';

// Tab-local presentation state, not included in the world or its save format.
const key='routinebound-paused-jump-v1';
const valid=(target,minute)=>Number.isSafeInteger(target)&&target>minute&&target<=MAX_MINUTE;
export function createPausedJumpStorage({getStorage=()=>globalThis.sessionStorage,restoreDeadlineMs=300,digest=async raw=>{
 const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
 return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}}={}){
 let generation=0;
 const discard=()=>{generation++;try{getStorage()?.removeItem(key);}catch{}};
 function readCandidate(minute){
  try{
   const saved=JSON.parse(getStorage()?.getItem(key)??'null');
   return saved&&valid(saved.target,minute)&&typeof saved.fingerprint==='string'&&/^[0-9a-f]{64}$/.test(saved.fingerprint)?saved:null;
  }catch{return null;}
 }
 return {
  discard,
  canRestore:minute=>readCandidate(minute)!==null,
  async remember(raw,target,minute){
   discard();
   if(typeof raw!=='string'||!valid(target,minute))return;
   const version=generation;
   try{
    const fingerprint=await digest(raw);
    if(version===generation)getStorage()?.setItem(key,JSON.stringify({fingerprint,target}));
   }catch{}
  },
  async restore(raw,minute){
   const version=generation,saved=readCandidate(minute);
   if(typeof raw!=='string'||!saved)return null;
   let timer;
   try{
    const fingerprint=await Promise.race([digest(raw),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),restoreDeadlineMs);})]);
    return saved.fingerprint===fingerprint&&version===generation?saved.target:null;
   }catch{return null;}
   finally{clearTimeout(timer);}
  }
 };
}

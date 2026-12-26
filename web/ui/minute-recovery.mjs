// Explicit isolated recovery copies. No operation here writes the ordinary save.
import {loadMinuteGame} from '../application/minute-engine.mjs';
import {minuteSaveKey} from '../minute-lab.mjs';

const prefix='routinebound-recovery-v1:';
const maxBytes=16*1024*1024;
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id);
function slotPrefix(id){if(!validId(id))throw Error('INVALID_RECOVERY_ID');return prefix+id+':';}
export function recoveryIdFromSearch(search){
 const ids=new URLSearchParams(search).getAll('recovery');
 if(!ids.length)return null;
 if(ids.length!==1||!validId(ids[0]))throw Error('INVALID_RECOVERY_ID');
 return ids[0];
}
function keys(storage){
 const out=[];for(let i=0,n=storage.length;i<n;i++){const k=storage.key(i);if(typeof k==='string')out.push(k);}return out;
}
// All adapter state (save, templates, session-only paused jumps) stays isolated,
// including list enumeration. Callers must never fall back to ordinary storage.
export function recoveryStorage(storage,id){
 const p=slotPrefix(id);
 const own=()=>keys(storage).filter(k=>k.startsWith(p)).map(k=>k.slice(p.length));
 return {get length(){return own().length;},key:i=>own()[i]??null,
  getItem:k=>storage.getItem(p+String(k)),setItem:(k,v)=>storage.setItem(p+String(k),v),
  removeItem:k=>storage.removeItem(p+String(k))};
}
export function validateRecovery(raw){
 if(typeof raw!=='string'||raw.length>maxBytes||new TextEncoder().encode(raw).length>maxBytes)throw Error('RECOVERY_SIZE');
 return loadMinuteGame(raw);
}
export function importRecovery(storage,raw,makeId=()=>globalThis.crypto.randomUUID()){
 const state=validateRecovery(raw),id=makeId(),p=slotPrefix(id),copy=recoveryStorage(storage,id);
 if(keys(storage).some(k=>k.startsWith(p))||copy.getItem(minuteSaveKey)!==null)throw Error('RECOVERY_EXISTS');
 // Unique random ID, one atomic setItem; quota failure leaves every prior slot intact.
 copy.setItem(minuteSaveKey,JSON.stringify(state));
 return id;
}
export function listRecoveries(storage){
 const out=new Set();
 for(const k of keys(storage)){
  if(!k.startsWith(prefix)||!k.endsWith(':'+minuteSaveKey))continue;
  const id=k.slice(prefix.length,-(minuteSaveKey.length+1));if(validId(id))out.add(id);
 }
 return [...out].sort();
}
export const recoveryMaxBytes=maxBytes;

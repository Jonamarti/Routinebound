import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initial,load,step} from '../web/engine.mjs';

// Minimal DOM contract harness; executes the real browser adapter, not a copy.
// Real-browser layout, focus semantics and accessibility still require E2E.
class Element {
 constructor(tag,doc){this.tagName=tag;this.doc=doc;this.children=[];this.attrs=new Map();this.style={};this.hidden=false;this.disabled=false;this._text='';this.id='';this.value='';this.className='';this.classList={add:n=>{this.className+=' '+n}}}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('')}
 set textContent(v){this._text=String(v);this.children=[]}
 append(...nodes){this.children.push(...nodes)}
 replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes)}
 setAttribute(k,v){this.attrs.set(k,String(v))}
 removeAttribute(k){this.attrs.delete(k)}
 getAttribute(k){return this.attrs.get(k)??null}
 contains(n){return this===n||this.children.some(c=>c.contains(n))}
 focus(){this.doc.activeElement=this}
 click(){if(!this.disabled){this.focus();this.onclick?.()}}
}
const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
const views=['world','profile','contacts','routine','economy','journal','settings'];
let serial=0;
async function session(start=initial()){
 const old={document:globalThis.document,location:globalThis.location,localStorage:globalThis.localStorage,confirm:globalThis.confirm};
 const doc={activeElement:null,createElement(tag){return new Element(tag,this)},getElementById(id){function find(n){if(n.id===id)return n;for(const c of n.children){const f=find(c);if(f)return f}return null}return find(this.body)}};
 doc.body=doc.createElement('body');const stack=[doc.body];const voids=new Set(['meta','link','img','br','input','hr']);
 for(const m of html.matchAll(/<\/?([a-z][\w-]*)([^>]*)>/gi)){
  const [whole,tag,attributes]=m;if(tag==='html'||tag==='head'||tag==='body')continue;
  if(whole.startsWith('</')){if(stack.at(-1)?.tagName===tag)stack.pop();continue}
  const n=doc.createElement(tag);for(const a of attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)){if(a[1]==='id')n.id=a[2];else if(a[1]==='hidden')n.hidden=true;else n.setAttribute(a[1],a[2]??'')};stack.at(-1).append(n);if(!voids.has(tag))stack.push(n);
 }
 const data=new Map([['routinebound-v1',JSON.stringify(start)]]);
 Object.assign(globalThis,{document:doc,location:{search:''},localStorage:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)},confirm:()=>true});
 try{await import('../web/app.mjs?test='+serial++);return {get:id=>doc.getElementById(id),doc,state:()=>load(data.get('routinebound-v1')),close:()=>{for(const [k,v] of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v}}}}catch(e){for(const [k,v] of Object.entries(old)){if(v===undefined)delete globalThis[k];else globalThis[k]=v}throw e}
}
test('HTML declares unique IDs, all views and persistent clock/event controls',()=>{
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 for(const v of views){assert.ok(ids.includes('tab-'+v));assert.ok(ids.includes('view-'+v));assert.ok(html.includes('aria-controls="view-'+v+'"'))}
 const hud=html.slice(html.indexOf('class="panel hud"'),html.indexOf('<nav'));
 for(const id of ['stats','hour','day','week','auto','urgent','warning','event'])assert.ok(hud.includes('id="'+id+'"'),id);
});
test('all seven views navigate without altering state and exactly one is visible',async()=>{
 const x=await session();try{const before=x.state();for(const view of views){x.get('tab-'+view).click();for(const other of views){assert.equal(x.get('view-'+other).hidden,view!==other);assert.equal(x.get('tab-'+other).getAttribute('aria-current'),view===other?'page':null)}assert.deepEqual(x.state(),before)}}finally{x.close()}
});
test('contact opens and returns with focus; details survive navigation and time',async()=>{
 const x=await session();try{x.get('tab-contacts').click();x.get('contact-f').click();assert.equal(x.get('contacts').hidden,true);assert.match(x.get('contact-info').textContent,/Sara/);assert.equal(x.doc.activeElement.id,'contact-back');x.get('tab-world').click();x.get('hour').click();x.get('tab-contacts').click();assert.match(x.get('contact-info').textContent,/Sara/);x.get('contact-back').click();assert.equal(x.get('contacts').hidden,false);assert.equal(x.doc.activeElement.id,'contact-f')}finally{x.close()}
});
test('daily agenda and hourly editor use normal commands and persist edits',async()=>{
 const x=await session();try{x.get('tab-routine').click();assert.ok(x.get('agenda').children.length<24);const day=1,slot=8;x.get('routine-day-'+day).click();const select=x.get('routine-slot-'+slot);select.focus();select.value='rest';select.onchange();assert.equal(x.state().week[day][slot],'rest');assert.equal(x.state().hour,0);assert.equal(x.doc.activeElement.id,'routine-slot-'+slot);assert.match(x.get('agenda').textContent,/Descansar/);x.get('tab-world').click();x.get('tab-routine').click();assert.equal(x.get('routine-slot-'+slot).value,'rest')}finally{x.close()}
});
test('critical alerts and event decisions remain accessible outside world view',async()=>{
 let start=initial();start.place='school';start.skills.coding=4.9;start.memory.coding=4.9;start=step(start,'study');start.hydration=5;assert.ok(start.event);
 const x=await session(start);try{x.get('tab-profile').click();assert.equal(x.get('urgent').hidden,false);assert.match(x.get('urgent').textContent,/Hidratación/);assert.equal(x.get('week').disabled,true);const reject=x.get('event').children[0].children.find(n=>n.textContent==='Rechazar');assert.ok(reject);reject.click();assert.equal(x.state().event,null);assert.equal(x.state().hour,start.hour);assert.equal(x.get('week').disabled,false);assert.equal(x.get('view-profile').hidden,false)}finally{x.close()}
});
test('world actions, global advance and economy remain synchronized with saved state',async()=>{
 const x=await session();try{x.get('place-gym').click();assert.equal(x.state().place,'gym');assert.equal(x.state().hour,1);x.get('action-train').click();assert.equal(x.state().hour,2);x.get('tab-economy').click();assert.match(x.get('economy-info').textContent,new RegExp(String(x.state().money)));x.get('hour').click();assert.equal(x.state().hour,3);x.get('tab-journal').click();assert.ok(x.get('log').children.length>0)}finally{x.close()}
});

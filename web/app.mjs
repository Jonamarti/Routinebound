import {world} from './world.mjs';
import {initial,activities,load,dayNames,dayIndex,plannedAt} from './engine.mjs';
import {executeCommand,createTraceBuffer} from './application/commands.mjs';
import {economyRules,canAfford,formatEuros} from './domain/economy.mjs';
const debugMode=new URLSearchParams(location.search).get('debug')==='1';
const saveKey=debugMode?'routinebound-debug-v1':'routinebound-v1';
const traces=createTraceBuffer();
let s=initial(),timer=null,editDay=dayIndex(0),saveWarning='',speed=1,refreshDebug=()=>{},commandWarning='';
try{const raw=localStorage.getItem(saveKey);if(raw)s=load(raw);editDay=dayIndex(s.hour)}catch{saveWarning='No se pudo cargar la partida anterior. No se sobrescribirá hasta que avances o guardes una rutina.'}
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{let n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
function btn(text,fn,disabled=false){let b=el('button',text);b.disabled=disabled;b.onclick=fn;return b}
function save(){try{localStorage.setItem(saveKey,JSON.stringify(s));saveWarning=''}catch{saveWarning='No se pudo guardar localmente.'}}
function pause(){if(timer){clearInterval(timer);timer=null}$('auto').textContent='Automático'}
function run(command,manual=true){if(manual)pause();const result=executeCommand(s,command);if(!result.ok){pause();commandWarning=result.code+(result.attemptedHour===null?'':' · hora '+result.attemptedHour);render();return result}commandWarning='';s=result.state;traces.append(result.trace);save();render();return result}
function render(){
 const date=new Date(Date.UTC(2030,0,1)+s.hour*3600000);
 let g=el('div','','stats');for(const [k,v] of [['Fecha',date.toISOString().slice(0,10)],['Hora',dayNames[dayIndex(s.hour)]+' '+String(s.hour%24).padStart(2,'0')+':00'],['Dinero',formatEuros(s.moneyCents)+' €'],['Próxima actividad',activities[plannedAt(s)].label]]){let n=el('div',k,'stat');n.append(el('strong',v));g.append(n)}$('stats').replaceChildren(g);
 $('needs').replaceChildren();for(const [k,n] of Object.entries({energy:'Energía',satiety:'Saciedad',hydration:'Hidratación',hygiene:'Higiene',health:'Salud',stress:'Estrés'})){let row=el('div',n+' '+Math.round(s[k])+'%','row'),p=document.createElement('progress');p.max=100;p.value=s[k];p.setAttribute('aria-label',n);if(k==='stress'?s[k]>75:s[k]<25)row.classList.add('critical');row.append(p);$('needs').append(row)}
 $('last').textContent=s.last?'Última acción: '+activities[s.last.actual].label+(s.last.detail?' · '+s.last.detail:''):'Tu historia comienza en casa.';
 $('warning').textContent=[saveWarning,commandWarning].filter(Boolean).join(' · ');
 $('skills').replaceChildren();for(const [k,n] of Object.entries({coding:'Programación',judo:'Judo',social:'Social'})){let row=el('div',n+' '+s.skills[k].toFixed(1),'row'),p=document.createElement('progress');p.max=100;p.value=s.skills[k];p.setAttribute('aria-label',n);row.append(p);$('skills').append(row)}
 let map=el('div','','map');for(const p of world.places){let b=btn(p.icon+' '+p.name,()=>run({type:'move',id:p.id}),!!s.event);b.style.left=p.x+'%';b.style.top=p.y+'%';if(p.id===s.place)b.className='current';map.append(b)}$('map').replaceChildren(map);
 let loc=world.places.find(p=>p.id===s.place);$('location').replaceChildren(el('p',loc.description));if(loc.rooms){let r=el('div','','rooms');for(const name of loc.rooms)r.append(el('span',name));$('location').append(r)}
 $('actions').replaceChildren();for(const [id,a] of Object.entries(activities))if(id!=='travel'&&(!a.place||a.place===s.place))$('actions').append(btn(a.label+(a.costCents?' · '+formatEuros(a.costCents)+' €':''),()=>run({type:'activity',id}),!!s.event||!canAfford(s.moneyCents,a.costCents??'0')));
 $('days').replaceChildren();dayNames.forEach((name,i)=>{let b=btn(name,()=>{pause();editDay=i;render()});b.setAttribute('aria-pressed',String(i===editDay));if(i===editDay)b.className='selected';$('days').append(b)});
 $('routine').replaceChildren();s.week[editDay].forEach((a,i)=>{let r=el('label',String(i).padStart(2,'0')+':00','row'),sel=document.createElement('select');if(editDay===dayIndex(s.hour)&&i===s.hour%24)r.classList.add('current-slot');for(const [id,v] of Object.entries(activities)){let o=el('option',v.label);o.value=id;sel.append(o)}sel.value=a;sel.onfocus=pause;sel.onchange=()=>run({type:'routine.set',day:editDay,hour:i,id:sel.value});r.append(sel);$('routine').append(r)});
 $('log').replaceChildren(...s.log.map(t=>el('div',t,'log')));$('contacts').replaceChildren(...world.npcs.filter(n=>n.id!=='p').map(n=>el('p',n.name+' · '+n.age+' años · '+n.job)));
 $('event').replaceChildren();if(s.event){pause();let e=el('div',(s.event==='project'?'Sara propone un proyecto.':'Sesión especial de judo.')+' ¿Invertir '+formatEuros(economyRules.opportunityCost)+' €?','event');e.append(document.createElement('br'),btn('Aceptar',()=>run({type:'event.resolve',accept:true}),!canAfford(s.moneyCents,economyRules.opportunityCost)),btn('Rechazar',()=>run({type:'event.resolve',accept:false})));$('event').append(e)}
 $('hour').disabled=$('day').disabled=$('week').disabled=$('auto').disabled=!!s.event;
 refreshDebug();
}
$('hour').onclick=()=>run({type:'advance',hours:1});$('day').onclick=()=>run({type:'advance',hours:24});$('week').onclick=()=>run({type:'advance',hours:168});
$('auto').onclick=()=>{if(timer)pause();else{timer=setInterval(()=>run({type:'advance',hours:1},false),Math.max(16,600/speed));$('auto').textContent='Pausar'}};
$('copydays').onclick=()=>{pause();if(confirm('¿Copiar este día a los cinco días laborables?')){run({type:'routine.copyWorkdays',day:editDay})}};
$('defaultdays').onclick=()=>{pause();if(confirm('¿Restaurar las rutinas semanales predeterminadas?')){run({type:'routine.restore'})}};
$('reset').onclick=()=>{pause();if(confirm('¿Reiniciar partida?')){editDay=dayIndex(0);s=initial();traces.clear();commandWarning='';save();render()}};render();

if(debugMode){const {mountDebug}=await import('./debug/ui.mjs');refreshDebug=mountDebug({getState:()=>s,commit:next=>{pause();s=next;save();render()},getTrace:()=>traces.read(),appendTrace:records=>traces.append(records),pause,setSpeed:n=>{speed=n},loadNormal:()=>{const raw=localStorage.getItem('routinebound-v1');if(!raw)throw Error('No hay partida normal guardada');const next=load(raw);s=next;traces.clear();save();render()}});document.body.classList.add('debug-mode');}

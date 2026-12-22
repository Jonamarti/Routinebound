import {createDebug,normalKey,toolkitVersion} from './core.mjs';
export function mountDebug({getState,commit,commitRoutine,pause,setSpeed,loadNormal,getTrace,appendTrace,listRoutines,getRoutineWeek}){
 const api=createDebug({getState,commit,commitRoutine,pause,setSpeed,getTrace,appendTrace,listRoutines,getRoutineWeek});
 Object.defineProperty(window,'RoutineboundDebug',{value:api,configurable:false,writable:false});
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 const button=(label,fn)=>{const b=node('button',label);b.type='button';b.onclick=fn;return b};
 const header=document.querySelector('header')??document.querySelector('.hud');const launch=button('DEV · F2',()=>toggle());launch.className='dev-launch';header.append(launch);
 const panel=node('section');panel.className='panel dev-panel';panel.hidden=true;panel.setAttribute('aria-label','Herramientas de desarrollo');
 const title=node('h2','Routinebound Developer Toolkit '+toolkitVersion);panel.append(title,node('p','Partida de pruebas independiente. Los cambios no afectan a la partida normal.'));
 const actions=node('div');actions.className='buttons';
 const output=node('pre','Escribe help para ver los comandos.');output.className='dev-output';output.setAttribute('role','status');
 const form=node('form');form.className='dev-command';
 const input=node('input');input.type='text';input.placeholder='money.set 1000000';input.setAttribute('aria-label','Comando de desarrollo');input.autocomplete='off';input.maxLength=256;
 const suggestions=node('datalist');suggestions.id='dev-suggestions';for(const cmd of api.listCommands()){const option=node('option');option.value=cmd.name;suggestions.append(option)}input.setAttribute('list',suggestions.id);
 const submit=node('button','Ejecutar');submit.type='submit';form.append(input,submit,suggestions);
 const modulePanel=node('div');modulePanel.className='buttons';const inspector=node('div');inspector.className='dev-inspector';const history=node('div');history.className='dev-history';
 function show(result){output.textContent=result.ok?JSON.stringify(result.result,null,2):'ERROR: '+result.error;refresh()}
 function exec(cmd){const r=api.execute(cmd);show(r);return r}
 actions.append(button('Multimillonario',()=>exec('scenario.load rich')),button('Experto',()=>exec('scenario.load expert')),button('Supervivencia',()=>exec('scenario.load survival')),button('Restaurar necesidades',()=>exec('needs.restore')),button('Validar',()=>exec('world.validate')),button('Trazas',()=>exec('trace.list')),button('Deshacer',()=>exec('debug.undo')),button('Clonar partida normal',()=>{if(!confirm('¿Sustituir la partida de depuración con una copia de la normal?'))return;try{pause();loadNormal();output.textContent='Partida normal clonada. No se modificó el guardado original.';refresh()}catch(e){output.textContent='ERROR: '+e.message}}),button('Exportar informe',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(api.report(),null,2)],{type:'application/json'}));const a=node('a');a.href=url;a.download='routinebound-debug.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}),button('Cerrar',()=>toggle(false)));
 panel.append(actions,form,output,node('h3','Módulos de simulación'),modulePanel,node('h3','Inspector de variables'),inspector,node('h3','Últimos comandos'),history);document.querySelector('main').prepend(panel);
 function refresh(){if(panel.hidden)return;modulePanel.replaceChildren(...api.modules().map(m=>{const b=button(m.label+': '+(m.active?'ON':'OFF'),()=>exec('module.set '+m.id+' '+(m.active?'off':'on')));b.setAttribute('aria-pressed',String(m.active));return b}),button('Perfil básico',()=>exec('profile.set basic')),button('Solo aprendizaje',()=>exec('profile.set learning')),button('Completo',()=>exec('profile.set full')));if(!inspector.contains(document.activeElement)){inspector.replaceChildren();for(const f of api.inspector()){const row=node('form');row.className='dev-field';const label=node('label',f.label);const field=node('input');field.type=f.inputMode?'text':'number';if(f.inputMode){field.inputMode=f.inputMode;field.maxLength=20}else{field.min=String(f.min);field.max=String(f.max);field.step='any'}field.value=String(f.value);field.required=true;label.append(field);const apply=node('button','Aplicar');apply.type='submit';row.append(label,apply);field.onfocus=pause;row.onsubmit=e=>{e.preventDefault();const cmd=f.command+' '+field.value;field.blur();exec(cmd)};inspector.append(row)}}history.replaceChildren(...api.history().slice(-8).reverse().map(x=>node('p',(x.ok?'OK ':'ERROR ')+'@'+x.hour+' '+x.command)))}
 function toggle(force){const open=force??panel.hidden;panel.hidden=!open;if(open){pause();refresh();input.focus()}}
 let historyPos=-1;form.onsubmit=e=>{e.preventDefault();if(input.value.trim()){exec(input.value);input.value='';historyPos=-1}};
 input.onkeydown=e=>{const h=api.history().map(x=>x.command);if(e.key==='ArrowUp'&&h.length){e.preventDefault();historyPos=historyPos<0?h.length-1:Math.max(0,historyPos-1);input.value=h[historyPos]}else if(e.key==='ArrowDown'&&historyPos>=0){e.preventDefault();historyPos++;input.value=h[historyPos]||'';if(historyPos>=h.length)historyPos=-1}};
 document.addEventListener('keydown',e=>{if(e.key==='F2'){e.preventDefault();toggle()}});
 return refresh;
}

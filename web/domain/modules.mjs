// Explicit optional simulation modules. Core clock, needs, and accounting remain mandatory.
export const definitions=Object.freeze({
 learning:Object.freeze({label:'Aprendizaje y desentrenamiento',requires:Object.freeze([]),mode:'frozen'}),
 events:Object.freeze({label:'Oportunidades y decisiones',requires:Object.freeze(['learning']),mode:'disabled'})
});
export const profiles=Object.freeze({full:Object.freeze({learning:true,events:true}),learning:Object.freeze({learning:true,events:false}),basic:Object.freeze({learning:false,events:false})});
export function moduleConfig(name='full'){if(!Object.hasOwn(profiles,name))throw Error('Perfil desconocido: '+name);return {...profiles[name]}}
export function validateModules(config){if(!config||typeof config!=='object'||Array.isArray(config)||Object.keys(config).length!==Object.keys(definitions).length||!Object.keys(definitions).every(k=>Object.hasOwn(config,k)&&typeof config[k]==='boolean'))throw Error('Configuración de módulos inválida');for(const [id,d] of Object.entries(definitions))if(config[id]&&d.requires.some(dep=>!config[dep]))throw Error(id+' requiere '+d.requires.join(', '));return true}
export function enabled(state,id){if(!Object.hasOwn(definitions,id))throw Error('Módulo desconocido: '+id);return state.modules[id]}
export function configure(state,config){validateModules(config);if(state.event&&!config.events)throw Error('Resuelve el evento pendiente antes de desactivar eventos');return {...structuredClone(state),modules:{...config}}}
export function setModule(state,id,value){if(!Object.hasOwn(definitions,id)||typeof value!=='boolean')throw Error('Módulo o valor inválido');return configure(state,{...state.modules,[id]:value})}
export function moduleStatus(s){return Object.entries(definitions).map(([id,d])=>({id,label:d.label,active:enabled(s,id),offMode:d.mode,requires:[...d.requires]}))}

# #152 I2b — propietario único experimental de Alex y la población

`createHybridPlayerTransactionLab(world, options)` se inicia desde un mundo
canónico fresco, con roster fijo, política social NPC activa y sin iniciativa
del jugador. Conserva una única copia privada de Alex y metadatos de roster,
no otra población canónica. La API restringida no permite inyectar resultados
de un oráculo ni avanzar por fuera del comando propietario.

- Avance: ejecuta únicamente el prefijo real de Alex con el kernel existente
  (sin despachar NPC canónicos). Reutiliza staging híbrido, reserva/atención
  compartida y matching local. La proyección canónica final se valida dentro
  de `spatial.reconcile`; comprueba tiempo, dinero y propiedad de encuentros.
  Solo después publica actores, índice, relaciones, historial y Alex.
- Cero minutos: reutiliza el comando canónico sobre una proyección privada
  para autorizar inicio/cancelación de encuentros, actividad principal y
  secundaria, o resolución de evento. Valida todos los actores y la reserva,
  prepara respuesta desligada y publica una sola vez. No importa estados
  de NPC externos.
- El parámetro de laboratorio `failBeforeCommit` induce un fallo DESPUÉS
  del staging/validación y antes de publicar; para un avance se ejecuta en
  el ámbito de rollback del índice espacial. No es un callback reentrante.
- `snapshot()` y respuestas contienen copias canónicas desprendidas;
  los informes compactos se agregan en `populationAdvance` por razón,
  no son recibos individuales inventados. No son un formato de guardado
  del registro híbrido ni una garantía de paridad exacta de aprendizaje.

## I2c — ventana completa e iniciativas
Los comandos temporales de hasta una semana siguen el plan compartido de
fronteras. Cuando cruzan una frontera, se bifurcan el mapa privado de
residentes y el índice espacial (anclas, expiraciones derivadas y métricas),
con un ámbito de borrador de NPC nuevo. Cada prefijo efectivo publica
exclusivamente en la bifurcación síncrona; ningún consumidor externo puede
observarla. Los registros previos y el pool de plantillas (solo lectura
durante avance) no se alteran. Si un prefijo se rechaza, una validación
falla o se induce un fallo final, se descarta la bifurcación entera. Se
verifican además las sumas de tiempo y dinero desde el inicio del comando.
El avance manual termina en su actividad real; eventos, comida, horizonte
e invitaciones detienen la ventana.

Se reutilizan las reglas canónicas de iniciativa y el orden: liquidar
encuentros existentes, ofrecer a Alex, y solo sin oferta iniciar contactos
NPC. Configurar y responder son comandos de cero minutos; una invitación
pendiente detiene todos los relojes. No se importa estado del oráculo.
El mundo inicial sigue siendo fresco y sin política de iniciativa previa.

El informe de una ventana múltiple acumula tiempos y libro mayor por razón,
eventos y promociones en orden. Los `detailedReports` solo se conservan
para actores detallados durante todos los prefijos positivos; no se
fabrican recibos individuales de los intervalos compactos. Las métricas
sociales suman trabajo de las fronteras (no personas únicas) y
`metrics.boundaryCount` cuenta prefijos. No se retienen todos los mundos.

Los comandos no soportados aún se rechazan antes del staging con
`unsupported:true`. La proyección O(N) por prefijo y el fork del índice
O(N) por ventana son decisiones de corrección: no extrapolar Scale C.

## I3a — punto de guardado canónico y transferencia explícita
Se elige la materialización explícita permitida por #152, no un segundo
formato que persista un heap, métricas o anclas privadas. `saveCanonical()`
proyecta cada actor al minuto ya comprometido (incluidas las leases de sueño),
valida el mundo propietario, serializa el formato versionado existente
`minute-lab-2` y verifica la igualdad de hechos tras `loadMinuteGame`.
No avanza tiempo, genera recibos, cambia LOD ni publica la proyección.
El JSON diagnóstico de `inspectRepresentations` no es una partida.

`loadHybridPlayerTransactionLab(raw, options)` valida primero el guardado
canónico completo, reconstruye índice/expiraciones desde la movilidad y
reserva los participantes de conversaciones activas. Crea un registro nuevo
con todos los actores en detalle al mismo minuto, incluso entre fronteras,
con invitación, evento, conversación secundaria o viaje en curso. No vuelve
a autorizar una reserva ni reproduce salarios. Opciones de LOD y cachés no
son hechos persistentes. Se conserva exactamente el aprendizaje acumulado,
incluida la aproximación ya materializada; una continuación con distinto
LOD no promete identidad bit a bit del aprendizaje futuro. Para evaluar
replay exacto se usa el mismo epoch materializado/detallado en ambos lados.
Los guardados canónicos anteriores siguen funcionando en su motor original;
la reentrada híbrida exige población, relaciones y política NPC habilitada,
sin activarlas implícitamente. No se altera el cargador público.

`handoffCanonical()` devuelve una partida canónica validada y retira el
propietario híbrido. `fallbackCanonical(command)` solo admite un conjunto
explícito de comandos conocidos fuera del alcance híbrido. Ejecuta ese
comando una vez sobre la proyección privada antes de retirar el dueño; un
rechazo o fallo anterior al commit conserva íntegramente el registro.
No hay catch-and-retry de errores de invariante ni fallback automático.
Tras transferencia, lecturas y comandos del dueño anterior se rechazan.
El consumidor pasa a usar exclusivamente el estado canónico devuelto.

Pendiente: medición de coste de proyección/recarga, integración de flag y
persistencia de navegador, materialización selectiva, error de aprendizaje
en continuaciones largas con LOD dinámico y QA móvil/escritorio. No activar
producción. El punto de guardado materializado no conserva la representación
privada ni reclama equivalencia de rendimiento con Scale C.

## I3b — primera reducción medible de materialización
La iniciativa del jugador antes necesitaba una proyección completa para
cada frontera habilitada y otra para publicar. Se comparte el predicado
barato de `invitationScanDue` (sin población), evitando la primera cuando
no corresponde escanear. Si corresponde, reutilizar la proyección privada
solo durante ese prefijo: una oferta no modifica registros NPC; el matching
sin oferta reemplaza los registros de sus participantes, que se proyectan
de nuevo. Todos los demás se reutilizan por identidad del objeto de staging
y mismo minuto/hidratación. No hay caché entre fronteras, tras rollback ni
fuera del propietario. La validación mundial final no se elimina.
`reuseOwnedProjection:false` conserva la doble proyección como control
experimental. Los contadores `populationAdvance.metrics.ownedProjection`
cuentan materializaciones, reutilizaciones y scans evitados, nunca hechos
de partida. La agregación multifrontera suma esos contadores.

Medición: `node scripts/audit-owned-projection.mjs --npcs=100 --minutes=1440 --repeats=3`.
El workflow dedicado usa 100/250/500/1000, un runner por cohorte y tres
pares de procesos frescos alternando orden. Mide los comandos reales de
Alex y NPC, con iniciativa activa y respuestas deterministas, incluyendo
proyección/validación/retorno, CPU, RSS pico, heap muestreado, p95 y máximo
por comando, tiempo y bytes de guardado y reentrada. Exige igualdad exacta
de traza/estado y minutos entre variantes; las mediciones de máquina no son
gates numéricos. La huella y verificaciones quedan fuera del reloj de
comandos, RSS incluye todo el proceso. No es un benchmark de UI, no
equivale a Scale C, ni acredita todavía el presupuesto de 1000 NPC jugables.
Sigue pendiente evitar materializar actores remotos en lecturas, latencia
del navegador, prueba móvil y flag opt-in; no activar producción.

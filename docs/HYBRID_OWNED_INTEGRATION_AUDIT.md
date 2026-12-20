# #152 I3b/I3c — auditoría del motor integrado, 17/12/2026

## Evidencia I3b
Commit medido: `0df87b99b7bd33efc42eee2df8bf150b486a2af3`.
[Workflow 50139099427](https://github.com/Jonamarti/Routinebound/actions/runs/50139099427), cuatro jobs correctos, Node 22.23.5 Linux x64,
tres pares de procesos frescos por tamaño. Jornada real de Alex y NPC,
iniciativa habilitada y respuesta determinista. Cada cohorte tiene su
propio runner: comparar variantes **dentro de la cohorte**, no inferir
escalado relativo exacto entre modelos de CPU distintos.

| NPC | Antes ms/día | Reutilización ms/día | Reducción mediana pareada | p95 después ms | RSS pico después MiB | Guardado/carga después ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 2471.415 | 1691.455 | 32.57% | 27.688 | 111.55 | 16.420 / 16.247 |
| 250 | 3631.221 | 2632.968 | 27.53% | 38.028 | 134.34 | 26.165 / 25.765 |
| 500 | 7854.073 | 5486.860 | 30.46% | 80.598 | 192.71 | 62.597 / 61.735 |
| 1000 | 19935.475 | 13895.207 | 30.55% | 215.268 | 245.67 | 143.595 / 163.854 |

La materialización baja al 50.25% en todos los tamaños. Huellas de
traza y estado, minutos, número de comandos, ofertas, contactos y bytes
de guardado idénticos entre variantes y repeticiones de cada cohorte.
1000: 1,440,000 actor-minutos, 240 contactos NPC completos, una oferta
a Alex, 2,206,735 bytes de guardado, 96,480 materializaciones frente a
192,000. RSS incluye todo el proceso; tiempos de huellas fuera del reloj
de comandos. Los números de día no son tiempo total del workflow.

**Decisión:** memoria bajo 512 MiB, pero 1000 NPC incumplen 5 s/día y
p95 100 ms incluso sin navegador (13.895 s y 215.268 ms). No se ha
medido semana integrada ni UI móvil. 100 y 250 son candidatos para
pruebas interactivas posteriores; no declarar un máximo jugable.
500 queda ligeramente por encima de 5 s/día en su runner.
No extrapolar el resultado favorable del laboratorio Scale C.

## I3c — atribución de coste y copia por actor
Se añade un modo **experimental**, desactivado por defecto:
`batchOwnedProjection:true` ensambla el actor compacto y clona una vez
por NPC, en vez de clonar cada componente por separado. Mantiene tanto
la validación individual como la mundial; no comparte agendas mutables
entre los NPC de una respuesta. No modifica aprendizaje, geometría,
consentimiento, salarios ni LOD. El control conserva el comportamiento
I3b exacto. `profileOwned:true` agrega tiempos únicamente dentro de un
comando; no persiste y se limpia también si se lanza un error.

`node scripts/audit-owned-projection.mjs --kind=batch --npcs=1000 --minutes=1440 --repeats=3`
compara control I3b con copia por actor (ambas con reutilización de
proyección y cronómetros activados). Las fases no se anidan:
`projection` incluye materialización y validación individual de
compactos; `worldValidation` es el validador del mundo propietario;
`npcDispatch`, `playerKernel`, `initiativeDecision`, `npcMatching`,
`detachedResponse`, `zeroTimeAuthorization` y `unattributed` (reservas,
geometría, índice, fork, agregación, conservación y overhead restante).
Mediana de cada fase por muestra; no sumar medianas como si fueran una
medición exacta única. El cronómetro de cada comando incluye el pequeño
overhead de medición. No equiparar estas fases a un perfil exclusivo de CPU.

Workflow dedicado: 100/500/1000, tres pares frescos, igualdad exacta de
trazas, aislamiento de snapshots y conservación de guardado. No hacer
default el candidato ni relajar validaciones sin resultados. Si la
validación mundial domina, investigar alcance de agendas inmutables,
verificaciones repetidas y lecturas causales antes de una nueva reducción;
no convertir el benchmark de Node en evidencia de UI.

## Resultados I3c y decisión

[Owned phase and clone audit 50140358188](https://github.com/Jonamarti/Routinebound/actions/runs/50140358188),
commit `f0f0e674f9b82d9f76443470163474dc4c6c0d8c`, tres pares por cohorte.
Todas las huellas, minutos, encuentros, ofertas y tamaños de guardado coinciden.

| NPC | Control I3b ms/día | Copia única ms/día | Reducción mediana pareada | p95 control / candidato ms |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 1122.131 | 1087.995 | 2.36% | 17.139 / 17.615 |
| 500 | 5632.898 | 5416.343 | 3.84% | 81.878 / 79.177 |
| 1000 | 10635.558 | 10423.482 | 2.78% | 162.164 / 157.823 |

Con 1000, en el control I3b del **mismo runner**, proyección 4848.409 ms
(~45.6% del tiempo de comandos), despacho NPC 2944.327 ms (~27.7%),
validación mundial 1770.169 ms (~16.6%), decisión de iniciativa 176.477 ms
y otros costes. Son medianas independientes, no un perfil CPU exclusivo.
Los runners I3b/I3c no son los mismos; no atribuir su diferencia absoluta
al candidato. La mejora marginal y el aumento leve de RSS pico no
justifican hacer default `batchOwnedProjection`. Se mantiene como
control experimental. El objetivo integrado de 1000 sigue incumplido.

## I3d — proyección local y validación consolidada

Candidato independiente `leanOwnedProjection:true` (por defecto false).
Al evaluar iniciativas en una frontera reconciliada, el índice deriva
solo los candidatos estacionarios del lugar/unidad residencial de Alex.
La lista mantiene el orden de roster y no incluye viajeros ni ocupantes
de otras viviendas. La vista privada parcial se usa **únicamente** para
`proposeInvitation`, que vuelve a comprobar percepción, conocimiento,
motivación, necesidades, reserva, disponibilidad y tiempo; jamás se
trata como partida válida, ni se pasa a un comando. Los actores leídos
conservan la validación individual y se reproyectan si cambia su entrada.

La proyección final de un compacto copia las filas de su agenda
inmutable de 7x24 strings por separado y clona el resto. Solo en
`projectValidatedWorld` se consolida la validación individual redundante
en el validador completo del mundo propietario, que sigue obligatorio
antes de publicar o devolver estado: aplica las mismas reglas de actor
y las comprobaciones adicionales de roster, agenda laboral, capacidad,
reserva, identidad, movilidad y relaciones. No se suprime validación
de promociones, lecturas causales, guardados importados ni comandos
canónicos. Los informes de tiempo/dinero y rollback no cambian.
`localCandidates` y `consolidatedChecks` cuentan trabajo, no hechos.
No hay cachés interfrontera; cada respuesta conserva agendas mutables
independientes y desprendidas.

Auditoría: `node scripts/audit-owned-projection.mjs --kind=lean --npcs=1000 --minutes=1440 --repeats=3`.
Control I3b con copia por componente y perfil habilitado frente a I3d
en el mismo runner. Este corte agrupa selección local y consolidación
final (no atribuir porcentajes separados sin otro experimento).
Cinco tests nuevos y comprobación adicional de candidatos estacionarios
contra percepción canónica en las 97 observaciones del día de 100 NPC
ya incluidas en CI. Validar paridad y coste antes de cambiar defaults.
Si la proyección completa permanece dominante, diseñar una interfaz
transaccional de observación selectiva con contratos de validación
explícitos, en lugar de seguir afinando copias marginales. Sin cambio
en UI ni activación en producción.

## Resultados I3d (17/12/2026)

[Owned local projection audit 50141449713](https://github.com/Jonamarti/Routinebound/actions/runs/50141449713),
commit `41fd9ba45fbc331a84c9da4b69094da4fbe698b9`. Tres pares
por cohorte, las tres auditorías verdes y huellas idénticas.

| NPC | Control ms/día | Local/consolidado ms/día | Reducción mediana pareada | p95 candidato ms | RSS pico candidato MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 1263.636 | 898.052 | 28.47% | 16.301 | 107.10 |
| 500 | 7250.965 | 4892.641 | 32.26% | 87.984 | 197.67 |
| 1000 | 13591.182 | 9050.744 | 34.10% | 171.306 | 263.52 |

1000: proyección 6469.032→1976.434 ms, decisión de iniciativa
199.602→16.312 ms, despacho NPC 3871.493 ms y validación mundial
2129.426 ms después. 86,315 comprobaciones individuales consolidadas,
247 candidatos locales a lo largo del día, 1,440,000 actor-minutos,
240 contactos completos y guardado de 2,206,735 bytes idénticos.
La mejora es sustancial, pero la latencia integrada 1000 aún incumple
objetivos. 500 cumple los límites diarios y p95 en este runner, no
acredita semana, navegador o móvil.

La CI funcional inicial (50141487973) fue 834/835: el fixture privado
programaba socializar en casa, pero la rutina canónica conduce al parque;
ambas variantes correctamente dieron OK sin invitación. Corregir el
fixture a descanso en casa para exigir la oferta real sin alterar reglas
ni reducir el test de privacidad. Requiere CI del nuevo SHA antes de merge.
Se conserva candidato opt-in hasta validación; no activar producción.

## I3e — interfaz observada del propietario (18/12/2026)

Se separa la lectura del jugador de la representación completa usada en
debug y guardado. `execute(command)` sigue con su respuesta canónica;
`executeObserved(command)` es una nueva entrada opt-in, no el default.
Devuelve los efectos y recibos del propio Alex y una
`observation: {kind:'hybrid-observation-v1', minute, player, encounters,
contacts}` desprendida. No incluye `state` canónico, registros remotos,
economía privada de NPC, agenda de terceros, contactos NPC-NPC, relaciones
globales ni informes diagnósticos de población. `observe()` hace la misma
lectura del minuto comprometido, sin avanzar, cambiar representación o
contadores del índice; usa geometría local y la regla de descubrimiento
existente para nombres. Los identificadores de contactos tienen la misma
semántica que la percepción canónica. No confundir observación con partida.

En un avance observado se monta una vista COMPLETA privada para el
validador ordinario, con la misma materialización fisiológica y de
aprendizaje (incluidas leases), pero sin clonar en profundidad los
registros ni agendas de los NPC para devolverlos al consumidor.
La vista toma prestados componentes privados exclusivamente en el
alcance síncrono de validadores de solo lectura; nunca se devuelve ni se
usa para ejecutar comandos. Se conserva cada comprobación de actores,
roster, capacidad, reloj, movilidad, dinero y reservas. La observación
y los informes se preparan antes de publicar, dentro de la reconciliación
o fork multifrontera. El informe interno de toda la población todavía
permite conservación total y rollback; la respuesta pública lo omite.
Cero minutos conserva la autorización canónica completa. El guardado,
handoff, reentrada y debug siguen materializando y validando el mundo.

`node scripts/audit-owned-observation.mjs --npcs=1000 --minutes=1440 --repeats=3`
compara control I3d (execute completo + observe) con executeObserved,
ambos con el mismo LOD y proyección local. Un checkpoint independiente
de TODO el mundo tras cada comando, más la comparación de percepción
canónica, verifica identidad exacta de hechos y traza del jugador.
El checkpoint se cronometra por separado en AMBAS variantes
(`auditSnapshotMs`); las huellas son un protocolo nuevo y no se comparan
con los hashes anteriores que incluían todos los informes NPC.
RSS incluye las comprobaciones y serialización de auditoría. El coste
de verificación puede influir en GC de ambas variantes. La medición
de comandos no pretende incluir un guardado ni render por comando.
No se ha conectado la interfaz real, ni se promete latencia móvil.
No activar producción. Después de medir: decidir si merece la pena
una nueva optimización de agendas/validación o pasar a un adaptador UI
experimental con pruebas end-to-end.

## I3e — resultados verificados (18/12/2026)

#165 fusionada en 4a94c36ee2a5f4a07565acf31580e39116ed6cc6.
CI exacta 50180408969: 841/841, 178 sintaxis; 8 SOAK_PARITY,
88 OCCUPANCY_VENUE y 4 huellas de resumen idénticas a main I3d.
Auditoría 50180372822, tres pares frescos por tamaño:

| NPC | Full + observe ms/día | Observado ms/día | Mejora pareada | p95 observado ms |
| --- | ---: | ---: | ---: | ---: |
| 100 | 1182.941 | 1087.660 | 7.60% | 20.629 |
| 500 | 4615.901 | 3762.854 | 18.48% | 67.229 |
| 1000 | 7160.875 | 5971.829 | 16.60% | 113.507 |

1000: RSS pico 241668 KiB, despacho 2944.509 ms, validación
mundial 1885.465 ms, proyección 414.155 ms. 98 comandos, 1,440,000
actor-minutos, 240 encuentros NPC completos, guardado 2,206,735 bytes.
Huellas exactas dentro de cada cohorte. El presupuesto de memoria se cumple;
el día y p95 integrados de 1000 aún no. Node no sustituye QA de navegador.

## I3f — candidato de validación estática

`cacheOwnedValidation:true` (false por defecto) exclusivamente en la
vista privada de `executeObserved`. Reutiliza el scope de validación
existente para agendas densas de datos propios profundamente congeladas,
plantillas esperadas congeladas, roster y capacidad programada solo si
las claves conservan identidad y valores requeridos. Las agendas mutables,
filas con getters y cualquier cambio relevante conservan el camino normal.
Las referencias tomadas prestadas no se convierten en agendas propias de
los borradores. No se cachean dinero, necesidades, tiempo, ubicación,
actividad, activación, atención, relaciones, consentimiento o reservas.
La carga, guardado, respuesta completa y autorización canónica conservan
su validación habitual. El scope solo retiene pruebas estáticas; un rollback
no publica ningún hecho, incluso si una prueba estática ya fue calculada.

`node scripts/audit-owned-observation.mjs --comparison=validation --npcs=1000 --minutes=1440 --repeats=3`
compara dos variantes observadas idénticas salvo este candidato. Checkpoint
completo y percepción independientes fuera del cronómetro de ambas;
huellas y contadores de trabajo idénticos obligatorios. Los resultados
OWNED_VALIDATION_CASE decidirán si conservar esta opción. No declarar
mejora, no activar producción ni reducir controles dinámicos.

## I3f — resultados verificados (18/12/2026)

CI exacta 50252280383: 845/845, 179 sintaxis. Ocho SOAK_PARITY,
88 registros de ocupación y cuatro resúmenes idénticos a I3e.
Auditoría 50252253126 (tres pares frescos por tamaño):

| NPC | Observado ms/día | Caché ms/día | Mejora pareada | p95 control/caché ms |
| --- | ---: | ---: | ---: | ---: |
| 100 | 1112.168 | 1063.801 | 5.54% | 22.134 / 20.402 |
| 500 | 2954.780 | 2792.422 | 6.14% | 52.958 / 53.859 |
| 1000 | 7818.363 | 7314.444 | 7.34% | 147.571 / 147.836 |

1000: validación 2340.924→1993.524 ms, RSS pico 239868 KiB.
Huellas exactas y mismos hechos. Mejora moderada sin reducción
consistente de p95; conservar opt-in, no cambiar el default ni extrapolar
tiempos entre runners. #166 fusionada en f80e8f6. Pasar a piloto UI
en vez de optimizaciones marginales indefinidas.

## I4a — piloto de navegador aislado

`hybrid-pilot.html` es un acceso manual desde Más de la partida granular.
No modifica entrada, claves ni motor de las partidas normales. Cohortes
4/10/25/50/100/250/500/1000, nueva partida explícita, perfil completo,
propietario híbrido y observación desprendida. Solo comandos admitidos
por el propietario; sin fallback automático. La política de detalle
existente se aplica a contactos reales del índice y relaciones privadas
en fronteras ya confirmadas; la respuesta solo contiene recuentos.
En este corte es estática (sin gracia dinámica). Si falla la conversión
de detalle, el bloque ya confirmado permanece y el piloto se detiene:
no se informa falsamente de rollback ni se reejecuta.

Saltos UI de hasta 24 h se despachan en bloques de hasta 15 min con
cesión entre bloques, detención por invitación/evento/comida/error y
pausa manual. No es una transacción de 24 h indivisible. Guardado
manual en `routinebound-hybrid-pilot-v1` (JSON canónico validado);
no se serializa la población por render o por avance. Reentrada
reconcilia al mismo minuto; errores de lectura/escritura conservan
los bytes anteriores. Se avisa de cambios sin guardar; no se confía
en unload de Android para persistir. La configuración de prueba usa
las optimizaciones opt-in validadas, no cambia defaults públicos.

El piloto no reemplaza el mapa/agenda/economía completos; habilita
acciones, viajes a pie, contactos, decisiones, reloj y persistencia.
El workflow Hybrid browser pilot usa Chromium real, escritorio (1000)
y viewport/touch emulado (100), captura pantalla y prueba ocho bloques,
guardado, recarga y aislamiento. No es un día integrado ni un Android
físico, ni una prueba de latencia de presentación. El coste DOM y
reconciliación se reporta aparte. Pendientes: CI exacta, smoke y pruebas
de interacción/pausas reales más amplias, medición diaria/semanal en
navegador, dispositivo físico y decisión de UX/autoguardado/worker.

### I4a — primera CI y corrección

CI 50253992488: 851/852. La prueba de reconciliación comparaba JSON
literal; el primer cambio del diff es el orden de campos de n1 después
de pasar a compacto. El contrato de I3a es igualdad exacta de hechos
al cargar, no orden de propiedades entre representaciones. Se exige
deepEqual del mundo validado completo, sin tolerancias, y se comprueba
que guardar/reconciliar de nuevo sin cambios es estable byte a byte.
No se modifica el algoritmo ni el validador para hacer pasar la prueba.

Smoke 50253966721 no llegó a abrir el navegador: Playwright 1.51.1
rechazó Ubuntu 26.04 de ubuntu-latest. Se fija Ubuntu 24.04 para estos
jobs y se acota el CSS del piloto para no heredar el grid de dos
columnas ni header flex de la página normal. Se amplía la prueba
con pausa tras un prefijo confirmado, conversación real de diez
minutos, guardado/recarga a mitad de encuentro, historial único y
captura de fallo. El fixture de interacción solo se usa en QA;
no se modifica la partida de usuario. Gate 853. Pendientes CI y
Chromium del nuevo SHA; todavía no hay evidencia visual ni p95 real.

## I4 — paired 500-resident browser week

Optional Playwright QA; no daily workflow change. From a clean checkout, with a
local app server on port 8080 and the optional browser QA package available:

```sh
export GITHUB_SHA="$(git rev-parse HEAD)"
node scripts/audit-hybrid-browser-day.mjs --size=500 --days=7 --accept-first-invitation
node scripts/audit-hybrid-browser-day.mjs --size=500 --days=7 --checkpoint-day=3 --accept-first-invitation \
  --compare=browser-results/desktop-500-days-7-checkpoint-0-accept.json
```

The same visible first invitation is accepted, other invitations and events
are declined, and the normal save stays untouched in independent browser
contexts. The second arm saves, reloads and resumes at minute 4320. The comparison
checks choices, committed encounter totals and all final saved facts (including
packed NPC records) via a canonical digest; only object key order is ignored.
Do not compare marks taken on different revisions as a parity pair.

On game source `52ee691` in Chromium desktop Linux, both arms ended at minute
10080 with 500 residents, EUR 592 and exactly one ten-minute encounter. Final
fact digests matched. P95 engine plus DOM was 80.7/76.9 ms; 208/174 main-thread
long tasks remained. A single pair is not performance acceptance, Android
verification or evidence of complete economy/housing integration. The default
one-day audit and its existing workflows keep their previous behavior.

## I5 — mobile-layout CPU stress, 250 and 500 residents (#151/#152)

The optional `--cpu-slowdown=4` uses Chromium's CPU emulation; it is not Pixel 7
hardware and does not model its memory limits, GPU or thermals. The audit
records the selected rate and Chromium version; a slowed run has a distinct
output name and cannot be paired against an unthrottled reload run. Defaults
and workflows are unchanged.

Run one simulated day through the real hybrid pilot with a fresh browser for
each repetition. Keep reports before the next repetition overwrites them:

```sh
export GITHUB_SHA="$(git rev-parse HEAD)"
for rep in 1 2 3; do
  for size in 250 500; do
    node scripts/audit-hybrid-browser-day.mjs --mobile --cpu-slowdown=4 --size="$size" || exit 1
    cp "browser-results/mobile-emulated-${size}-cpu4.json" "browser-results/mobile-emulated-${size}-cpu4-${rep}.json"
  done
done
```

Measured on game source `c491a72`, Chromium 131.0.6778.0, Node 24.24.0 on Linux,
Pixel 7 viewport emulation, 4× CPU slowdown. Measurements are medians of three
fresh runs per cohort. This is separate from the Node 22 headless budget.

| Residents | Wall / simulated day | P95 engine + DOM | P95 DOM | Tasks >50 ms | Worst task (median of run maxima) | Reload |
| --- | --- | --- | --- | --- | --- | --- |
| 250 | 12.51 s | 164.7 ms | 3.9 ms | 93 | 386 ms | 0.79 s |
| 500 | 22.38 s | 324.6 ms | 6.2 ms | 97 | 620 ms | 1.21 s |

All six reached minute 1440, with Alex at home with EUR 461.20 and one
visible invitation declined at minute 555. Final facts matched across repeats
within each cohort; reloading the saved result kept those facts intact.
The 250 and 500 states are not expected to match each other. Engine-step
work dominates the measured blocks, rather than DOM rendering. No tested
cohort met the provisional 100 ms p95 target in this stress setup. Treat
smaller batches or off-thread execution as hypotheses, not acceptance on
physical Android or authorization to change the shipped simulation.

## I6 — worker protocol experiment (QA only)

`node --test test/hybrid-worker-transport-lab.test.mjs` exercises the
experimental transport without loading the game. It permits one request in
flight. Pause stops the next mutation, not the one already sent. Only the
caller may restore a durable checkpoint; a timeout, lost response, worker
failure or malformed matching response closes the session without retry.
Prior worker messages and prior deadlines cannot commit a result in the new
session. The transport is not imported by the application.

A local Chromium 131 prototype exercised the existing session with 500
residents through minute 600 and the same response to the invitation at 555.
The unthrottled worker/main pair produced byte-identical saves and the same
15-minute boundaries; the initiating thread recorded 0 versus 4 tasks over
50 ms (no claim about full renderer workload or physical Android). A separate
100-resident UI prototype preserved the same save after pause and reload.
Dropping the receipt after a real worker commit at minute 30 did not overwrite
the confirmed minute-15 checkpoint or replay the command. These tests do not
establish UI integration, multi-tab storage arbitration, or scale acceptance.

### Confirmación del guardado aislado

`node --test test/hybrid-worker-checkpoint-lab.test.mjs` ensaya el intercambio
entre dos escritores que cooperan. Cada escritor lee el checkpoint explícitamente,
pide el mismo Web Lock exclusivo por clave, vuelve a leer dentro del bloqueo
y solo escribe si coinciden los bytes esperados. Gana la primera escritura
confirmada, no la partida cuyo reloj va más adelantado. Tras un conflicto
hay que recargar; la intervención de una pestaña no cambia la ranura ordinaria.
Un navegador sin Web Locks, una lectura fallida o un fallo de cuota no confirman
el guardado. Confirmación significa que `setItem` terminó correctamente, no
que los datos sobrevivan a borrar los del navegador. La prueba no coordina
escritores que ignoren el bloqueo. Este módulo no se importa desde la web pública.

En un prototipo local con Chromium (Pixel 7 emulado, 100 residentes), dos
pestañas partieron del mismo minuto 0. Se confirmó el minuto 5 y se rechazó
el 15 obsoleto; recargar recuperó exactamente la partida confirmada. La prueba
con Web Locks deshabilitado y la de fallo simulado de cuota conservaron el
checkpoint anterior. No es una validación de Android físico ni del modo normal.

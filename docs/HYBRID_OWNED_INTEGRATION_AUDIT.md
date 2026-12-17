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

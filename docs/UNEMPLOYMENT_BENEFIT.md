# #124 F1: fictional unemployment benefit domain contract

Knot: payroll and the food bank do not provide contributory benefits.

This pure, inactive contract explicitly files and resolves a claim, checks
confirmed historical contribution spans within a supplied lookback and
requires evidence of unemployment. A supplied future payment schedule, policy ID
and decision delay make test rules configurable. They are **not** balance
defaults and do not model a real jurisdiction. A paid installment conserves
cents between a separate supplied fund and the recipient. Repeating settlement
on the committed state cannot double-pay; a missed installment or a changed
employment spell requires an explicit reconciliation, not an automatic transfer.

The application has not been wired. Before activation, preserve claim and
employment history canonically; bind evidence and schedules to the authoritative
policy and actor; prevent duplicate claims or reuse of credited contribution
periods at the ledger level; define what happens on reemployment/missed payment
and exhaustion; and execute decisions and paired money transfers atomically
in the real minute and hybrid engines (including LOD and restore). Institutional
funding, job search, UI and real save migration remain separate. No claim,
calendar, work score, reserve or default in the current game is changed.

The prior food-aid audit ran six 90-day pairs using 100 NPC plus Alex:
[50482666337](https://github.com/Jonamarti/Routinebound/actions/runs/50482666337).
All six pairs matched economic histories in both engines, including the first
35 stress days versus the previous artifacts. In stress, 67 / 32 / 6 residents
were sampled in critical hunger with payroll only / reserves / shared bank;
11 / 11 / 1 were sampled at zero health at least once. None were sampled at
zero at day 90. One resident (Alex, whose audit assumption is no bank visit)
still reached zero in the bank stress arm. No claim is made about continuous
time in need, the effects of manual player collection, or live defaults.

## F2: canonical application and award ledger (still inactive)

A repeated application is idempotent only for the same ID, actor and minute.
A final decision on a claim is replay-stable. At most one award per employment
spell and one unfinished award per actor. In this conservative contract, a
reapplication against an unfinished award is denied until a later lifecycle
slice defines suspension, resumption and closure. An award records only the
minimum qualifying verified minutes under the supplied rule; the lab selects
the earliest unused intervals deterministically. Denials consume none. When a
later claim's lookback overlaps prior attributed intervals, those portions
cannot be reused. Actor histories are independent.

An existing ledger and its used evidence are validated on load. The caller
must commit state, account balances and the payment receipt together. No
compaction of spent evidence, automatic closure or catch-up is added. No
world stores, accepted job events, existing saves, UI, defaults or engines
are wired by this slice. To integrate, feed actual paid intervals and job
events, not schedules or a balance heuristic.

### Normal 500-NPC desktop candidate

[Matched trial at 500 NPC plus Alex](https://github.com/Jonamarti/Routinebound/actions/runs/50487581442):
with payroll only versus reserves plus bank, 318 versus 107 residents sampled
in critical hunger on day 31, 318 versus 116 at least once in 35 days,
no sampled zero-health actors in either arm. The bank arm completed 105
NPC visits; Alex did not deliberately visit. The comparison does not isolate
reserves vs aid, validate Android, or approve default balance.

## F3: prospective evidence at the wage boundary (opt-in)

The shared monthly payroll kernel can optionally track positive-rate elapsed
intervals when every minute in that interval really accrued wages. Both
detailed and compact engines already use that boundary. Breaks remain gaps;
an aggregate with fewer paid than elapsed minutes records only a count of
unlocated minutes, never a made-up sequence of work. The snapshot claims no
history before enabling evidence and exposes the latest period only after a
nonzero payroll settlement. Fractions and cash transfers retain their existing
rules; an unsettled or zero-value period is not claim evidence.

The option is only enabled on a fresh payroll in tests, not on live
characters or existing saves. Exact intervals and the last sealed period can
be saved/reloaded once prospectively enabled. This does not yet retain
multiple closed months for eligibility, assign employment spells or submit a
claim. Durability, retention and consumers must be specified before enabling
for new games. Tests compare a real paid NPC and Alex including an unpaid
break across both engines and hybrid reentry, without changing balances.

## F4: conservar periodos pagados sin inventar cobertura

Registro inactivo por actor, iniciado en la activación prospectiva de nómina.
Archiva recibos y evidencia verificada de periodos consecutivos, detecta
saltos y no duplica un mes al recibir el mismo cierre dos veces. Una consulta
devuelve los intervalos conocidos y un estado explícito: periodos liquidados
completos, faltantes (incluido el mes todavía abierto), o minutos trabajados
cuya ubicación es desconocida. Un intervalo efectivo no se suma dos veces en
la consulta si cruza dos meses: se fusionan solo los bloques adyacentes.

No se deduce elegibilidad de un archivo parcial. No se conectan todavía el
archivo por actor y las decisiones de #124 a una transacción de mundo ni se
define retención o política de despido/cotización. El contrato presupone que
el llamador vincula el recibo al actor correcto y confirma el cierre con la
nómina; no autentica datos proporcionados externamente. No se alteran saves,
ajustes, cuantías ni el comportamiento de ninguno de los motores.

## F5: consulta del archivo al resolver (sin activar)

El adaptador del registro de solicitudes toma la ventana retrospectiva de la
misma regla que evalúa la solicitud. Solo consulta meses del actor cerrados
a fecha de la decisión. Si falta un mes o no se sabe dónde situar el trabajo,
la solicitud queda pendiente sin consumir derechos y sin tratar el hueco
como cero. Un mes cerrado y observado sin trabajo sí puede justificar una
denegación; una solicitud aún dentro del plazo no toca el archivo.

El ensayo recorre nómina, archivo serializado, adjudicación y un abono
ficticio sin duplicados. Aún no se crean solicitudes en vivo, no se conecta
la situación laboral real del juego ni se cobran prestaciones por defecto.

## F6: historial de altas y ceses (contrato inactivo)

El historial de un actor comienza desconocido; ni la agenda ni la ausencia de
salario constituyen un cese. Un escritor futuro aportará eventos ya aceptados
de alta o cese para una relación identificada. Un cambio directo de empleador
es un solo evento y no inventa un intervalo de desempleo. No se admiten
relaciones simultáneas ni dos cambios distintos del mismo actor en el mismo
minuto; esa limitación pertenece a este corte, no al mercado laboral futuro.
Repetir exactamente un ID es inocuo; reutilizarlo con otros hechos se rechaza.
Puede consultarse un minuto pasado sin leer cambios futuros como hechos vigentes.

No se registra ningún evento desde los motores ni se conecta este historial
al adjudicador. Antes de conectarlo, validar la procedencia de eventos y decidir
cómo tratar empleo previo desconocido y continuidad, suspensión o reanudación
de prestaciones. No se inventan altas previas en partidas ni se abona dinero.

## F7: decisión a partir de historial y nómina (laboratorio)

El adaptador no acepta un estado laboral proporcionado por la interfaz. Lee
la evidencia de ese actor al solicitar y al decidir; todo periodo laboral
desconocido en esas dos consultas mantiene la solicitud pendiente, sin consumir
derechos. Una alta posterior no se lee retroactivamente. Si la situación es
conocida, conserva las reglas previas de plazo, cambio de tramo de desempleo y
cotizaciones realmente liquidadas. No conecta actores, contratación, economía,
suspensión de pagos ni migración al mundo en vivo.

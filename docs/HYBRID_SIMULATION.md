# Simulación híbrida urbana — decisión de arquitectura (#38, #28, #34)

## Decisión aprobada

Mantener el motor individual detallado como referencia; adelantar una
arquitectura híbrida de acontecimientos y niveles de simulación. No invertir
más en agrupar dos ticks de sueño sin beneficio medido. El experimento #140
probó 28 días con 100 NPC: 22.308 de 268.800 llamadas evitadas, equivalencia
de informes y guardados, pero el segundo benchmark (CI 49641473630, job
152889249955) dio ratio mediano de tiempo 1,044 y CPU 1,102, sin ahorro
significativo de RSS. No activar ni ampliar el experimento a trabajo.

## Contrato de niveles

| Nivel | Personas | Estrategia |
|---|---|---|
| 0 | Alex | Motor completo, reloj autoritativo y consentimiento. |
| 1 | Familia, amistad cercana, NPC perceptibles, reservados o con dependencia causal importante | Motor completo, fronteras exactas y resolución minuto a minuto cuando proceda. |
| 2 | Conocidos, compañeros, vecinos con contacto | Individuo persistente, planificación por eventos y componentes simplificados explícitos. |
| 3 | Desconocidos | Individuo compacto, agenda/actividad, viajes, recursos y acontecimientos importantes; no cada minuto de aprendizaje. |
| 4 | Población no individualizada | Cohortes exclusivas por barrio, hogar/empleo y otros atributos necesarios; futura reconciliación de agregados. |

LOD no equivale a visibilidad, cámara, importancia narrativa fija, ni
autorización de lectura de datos privados. Un desconocido presente se
promueve antes de una interacción sin revelar su identidad. Familia,
amistades, contacto y reservas pinzan el detalle; dependencias críticas
pueden pinzarlo temporalmente sin proximidad. La política inicial usa
los umbrales de relación existentes; afinarlos y añadir histéresis y
vencimiento de dependencias con pruebas, no con un límite rígido de NPC.
Los 100 actuales siguen siendo individuos; LOD4 está desactivado.
Las cifras 1.000, 10.000 y 100.000 son objetivos escalonados, no
capacidades demostradas.

## Eventos, interrupciones y reloj

Una cola global indexada ordena por (minuto, fase, urgencia, clave).
La urgencia nunca permite ejecutar un evento de mañana antes del de hoy.
Para un mismo minuto: reconciliar tramos y efectos devengados/completados,
atender incidentes, decidir/replanificar, observar/reservar. Conservar
orden estable de liquidaciones y empates; ningún handler puede reinsertar
trabajo en una fase ya procesada. Una previsión es reemplazable por clave;
no acumular tombstones ni copiar todas las futuras citas a la cola. La
agenda conserva intenciones a largo plazo, la cola solo próximas
fronteras e incidentes necesarios. Una pila individual guarda candidatos
a reanudación tras interrupciones; revalidar obligaciones, salud, lugar,
recursos y consentimiento antes de reanudar, nunca forzar el retorno.

Ejemplo: dormir 00:00–06:00, incidente 02:37. Materializar hasta 02:37;
evaluar si despierta; cancelar/reemplazar la frontera anterior si procede.
La agenda queda pendiente de replanificación. Un evento externo puede
producirse aun si coinciden otros eventos o el NPC está fuera del mapa.
No simular retrospectivamente un historial inexistente. No actualizar
toda la población en cada evento; los consumidores consultan registros,
índices espaciales y dependencias, no barridos globales.

## Estado compacto, promoción y economía

Identidad estable, hogar/unidad, empleo, horario, trayecto físico,
saldo/patrimonio/deuda, relaciones y contactos del jugador, salud,
formación y acontecimientos vitales son persistentes o reconstruibles
desde hechos registrados. Una entidad pertenece a una única representación
autoritativa. Las agendas y catálogos repetidos pueden compartirse
inmutables; separar datos de identidad, estado mutable y planificación.
El anchor temporal no es un reloj autónomo: es el minuto de la última
materialización, siempre subordinado al reloj global.

Primera prueba compacta: conserva exactamente necesidades de punto fijo,
lugar, actividad, saldo y fracción de nómina en intervalos estacionarios
de sueño/descanso/trabajo permitidos por el horizonte existente. Una
frontera antes de hidratación, medianoche o fin de actividad fuerza
reconciliación; posible overflow, secundaria, ruta u otro caso no
soportado vuelve al detallado. Nómina compacta conserva dinero, no
pretende reproducir los recibos minuto a minuto. No hay todavía
aprendizaje reducido calibrado, planificador de rutina compacto,
desplazamiento compacto o promoción canónica. La prueba no cambia el
guardado ni el motor activo. Solo compara los campos retenidos; el
motor detallado sigue siendo autoridad durante el laboratorio.

Para una promoción futura, reconciliar primero efectos compartidos,
posición, eventos y reservas; reconstruir componentes no retenidos
mediante reglas de evolución reducida versionadas desde los anchors
y hechos conservados, no inventar interacciones, ni saltos de dinero,
conocimiento o ubicación. Despromoción solo en frontera segura, sin
sesiones/compromisos incompatibles. Mantener invariantes de recursos y
población entre niveles; un cierre empresarial puede afectar a todos
sus empleados aunque el dueño esté en LOD3. LOD4 requiere un registro
de pertenencia exclusivo y transferencias que conservan individuos,
hogares, puestos, dinero y recursos. No agregar de nuevo a una
persona ya materializada.

## Orden de implementación

1. H1 (este corte): política derivada, calendario cronológico indexado,
   reemplazo/cancelación y prioridad de interrupciones. Pruebas sobre
   los 100 NPC reales; no sustituir aún el planificador.
2. H2 (primer laboratorio en este corte): intervalo individual compacto
   y despacho real de fronteras/una intervención anterior; conservar
   campos económicos/fisiológicos exactos. Siguiente: agenda compacta
   por tramos, viajes con rutas físicas, cuidados y liquidaciones;
   modelar y medir errores aceptables de aprendizaje reducido.
3. H3: transiciones LOD1↔2↔3, pin/histéresis, historia persistente,
   callbacks de observación y eventos que afectan a varios niveles.
   Pruebas de promoción durante viaje, turno, interrupción y guardado,
   dependencia de empresa y encuentro, fallo atómico y consentimiento.
4. H4: índice espacial compartido y planificador integrado; eliminar
   barridos solo con equivalencia detallada y contratos explícitos de
   simplificación, preservar orden causal. Medir a 100 y después 250,
   500 y 1.000 individuos integrados.
5. H5: estado compacto/agenda compartida y persistencia real, simulación
   de cohortes, expansión procedural y reconciliación económica. Solo
   después, pruebas escalonadas de miles/decenas de miles de habitantes
   o población equivalente. Separar RAM del motor de RAM del renderer.
6. H6: UI/Worker y rendimiento móvil/escritorio, QA real y presupuestos
   fijados con las mediciones. No introducir paralelismo no determinista.

## Validación de este laboratorio

Los tests ejercitan orden causal, cancelación, promoción derivada,
identidad privada, interrupción real del intervalo de sueño, hidratación,
nómina, medianoche y rechazo de casos incompatibles. Una prueba obtiene
los anchors de un barrio real de 100 NPC a minuto 15 y despacha las
fronteras de los residentes desconocidos que siguen durmiendo hasta
minuto 60; compara cada proyección con el motor detallado. No mide una
ciudad integrada híbrida ni demuestra una mejora de CPU/RAM. Mantener
las huellas, replays de 28 días y pruebas anteriores sin cambios.

## H2b — agendas compartidas y rutinas compactas autónomas (laboratorio)

Los resultados exactos de H1/H2 (#141, CI 49657201583 y 49657145886)
fueron 724 pruebas, 134 comprobaciones de sintaxis, 2 LOD1, 0 LOD2,
98 LOD3 al inicio y 98 despachos compactos frente a 294 visitas de
15 minutos durante el intervalo aislado de 45 minutos. La rama se
fusionó sin cambiar el comportamiento del motor activo.

El siguiente laboratorio introduce un pool de agendas inmutables,
deduplicadas por contenido y codificadas en tramos semanales. Cada
residente guarda una clave; el pool conserva una única vista densa
congelada por plantilla para reutilizar el planificador existente.
No confundir el tamaño serializado de los tramos con RAM real: la
vista densa compartida y los índices también consumen memoria.

El calendario ejecuta agendas completas de peatones independientes:
sueño, descanso, trabajo, estudio, entrenamiento, ocio, alimentación,
aseo, bebida y desplazamientos a pie. Reutiliza el planificador
canónico para decisiones y rutas; no sustituye viajes por teletransporte.
Cada evento materializa solo al propietario, hasta fin de actividad,
medianoche, hidratación o fin del intervalo. La bebida automática
compatible consume un minuto secundario, no añade tiempo; salario
por tramo conserva céntimos y resto, comidas se cobran al finalizar,
y la vivienda se liquida una vez a medianoche. El informe compacta
movimientos de dinero por causa en vez de guardar recibos por minuto.
No se calcula aprendizaje detallado ni se inventan contactos.

Los registros compactos son proyecciones explícitas, no nuevos
guardados canónicos ni una simulación integrada. El laboratorio
rechaza secundarias activas, incidentes, vehículos, alimentos
domésticos y operaciones que fallan (por ejemplo overflow).
No puede saltarse una interrupción o encuentro compartido en una
futura integración: esa responsabilidad corresponde a H3/H4. Si una
operación no es compatible, el futuro adaptador deberá materializar
y usar el motor detallado con rollback; aquí se rechaza la prueba
sin publicar resultados parciales.

Seis pruebas adicionales: deduplicación y calendario semanal, posición
en ruta, trabajo/hidratación/medianoche, comida/aseo y continuidad tras
partir un intervalo, rechazo atómico y un día de 100 individuos reales.
Para cada residente, comparar con un comando detallado independiente
las necesidades, actividad, ubicación/posición, slot servido, dinero,
resto de nómina y totales de tiempo/recursos; no equiparar aprendizaje,
recibos individuales o encuentros sociales. Gate mínimo 730. El
registro HYBRID_COMPACT_ROUTINE mide plantillas y despachos de frontera,
no una aceleración de una ciudad híbrida integrada.

## H2c — comparación controlada de CPU, RAM y persistencia de laboratorio

```sh
node scripts/compare-compact-routine.mjs --npcs=100 --minutes=1440 --pairs=5 --repeats=3 --days=28
```

El job separado de esta PR compara los motores independientes con
las mismas identidades y agendas reales, cinco parejas de procesos
nuevos alternando orden, calentamiento equivalente y tres repeticiones.
Mide tiempo de avance y CPU sin cronometrar el hashing ni la verificación.
La huella común comprende necesidades, posición y ruta, actividad,
agenda y slot servido, dinero/resto y totales de tiempo/recursos; no
habilidades, recibos individuales, relaciones ni historia omitida.
La igualdad de esa proyección es obligatoria. Los tamaños de estados
reales se informan por separado (registro detallado completo vs
residentes y plantillas compactas), no como equivalencia de guardados.

Métricas de memoria: RSS pico de todo el proceso, RSS y heap después de
GC con un estado de salida vivo, liberados los resultados/informes y
entradas originales; la representación compacta incluye el pool y
sus vistas densas e índices. Las cifras contienen módulos, JIT, creación
del fixture y validaciones, no son RAM exclusiva de NPC ni RAM del
navegador. No exigir un umbral de rendimiento como prueba funcional.

El replay ejecuta 28 días independientes y reconcilia cada día y cada
residente con el motor detallado. Recarga los actores detallados con
el loader existente y reconstruye desde cero las plantillas y registros
compactos del checkpoint de laboratorio, validado por avance cero.
No es una migración ni un formato de partida de producción. Rechaza
plantillas malformadas, claves duplicadas y registros inválidos; exige
huella de traza y conservación de minutos, ingresos, gastos, rutas y
cuidados. Tres pruebas adicionales, gate 733. Si la comparación es
favorable, solo demuestra el potencial del núcleo reducido: la
integración H3/H4, aprendizaje reducido y efectos sociales pueden
modificar el coste real. Mantener intacto el motor activo.

## Resultados H2c y H2d — reducir también el coste de las agendas

La auditoría del head 9fa331e1c455b278e2e4283818d8983ff4d58137
(PR 49661069768, job 152959496519) completó cinco parejas de procesos
y 28 días de replay exacto de campos retenidos en 100 individuos.
Medianas por día: 274,217 ms detallado / 38,825 ms compacto;
ratio emparejado 0,138 (0,132–0,159); CPU ratio 0,226 (0,210–0,264);
RSS pico ratio 0,706; heap post-GC ratio 0,619. Son mejoras del
núcleo independiente, no de la ciudad integrada. En 28 días:
4.032.000 actor-minutos, 724.800 remunerados, 11.400.960 m caminados,
89.220 fronteras y 735.620 recibos detallados frente a 7.600 entradas
de ledger agrupado; 28 checkpoints iguales en la proyección común.

Un resultado adverso: al día 1 el checkpoint compacto v1 ocupaba
250.048 B frente a 200.342 B detallados; 45 agendas con 3.923 objetos
de tramo repetían etiquetas y nombres. H2d sustituye ese formato por
una cadena de 168 símbolos por semana y un diccionario ordenado
versionado, compartidos por contenido. Conserva una única vista densa
inmutable por plantilla y genera los tramos legibles solo cuando se
solicitan. El lector del laboratorio admite v1, escribe v2, valida
diccionario/longitud/códigos/claves y conserva todos los slots.
Medir de nuevo CPU, memoria y bytes en la revisión actual; la mejora
de almacenamiento no se declara verificada hasta el nuevo gate.

## H3a — transiciones reversibles y continuidad exacta (primer corte)

El registro experimental mantiene una sola representación por ID:
detallada o compacta (LOD2/3 aún comparten kernel). La despromoción
extrae campos compactos y retiene una cápsula de continuidad con
perfil, aprendizaje, log y eventos previos; no borra conocimientos
ni inventa contactos. Rechaza perfiles/metadata/actividades no
soportados y no acepta al jugador. La promoción reconstruye y
valida el actor; un pin causal obliga a promover antes de leerlo o
interactuar y bloquea democión hasta liberar el pin.

La primera versión solo avanza sin pérdida si el perfil básico
congela aprendizaje o, en perfil de aprendizaje, no hay actividad
de habilidad. En este último caso acumula tiempo inactivo y aplica
la recurrencia de desentrenamiento existente al promover, sin
inventar práctica. Si el tramo contiene estudio, entrenamiento u
ocio con habilidad, se rechaza atómicamente todo el lote; el
adaptador futuro debe promover y ejecutar detallado, no perder
tiempo. No es aún el modelo reducido de práctica. Cada grupo
respeta su configuración de hidratación. No hay reloj global
mixto, persistencia de cápsulas, historial social nuevo ni
reservas compartidas; las transiciones viven en un laboratorio
privado. El benchmark H2c no incluye el coste de estas cápsulas.

Cinco pruebas de transición: propiedad exclusiva/pins, interrupción
de sueño con aprendizaje no nulo, promoción durante viaje, perfil
básico con políticas distintas, rechazo atómico de práctica o
secundarias/metadata no modeladas. Una prueba más comprueba
compatibilidad y ahorro de codificación de agendas. Gate 739.
Siguiente: definir y calibrar aprendizaje reducido por exposición
real, política de ascenso/descenso e histéresis; integración causal
de reservas y posición, no activar automáticamente LOD reducido.

## H3b — aprendizaje reducido medido, no inventado

El audit de H2d (PR 49662663244, job 152965211615) mantuvo los 28
checkpoints y la huella de H2c. En ese runner: 334,439 ms frente a
52,547 ms, ratio de tiempo emparejado 0,154 (0,143–0,158), CPU 0,238,
RSS pico 0,674, heap post-GC 0,582. Checkpoint v2 de 44.595 B frente
a 200.342 B detallados; el anterior v1 era 250.048 B. Estos resultados
excluyen cápsulas de continuidad y aprendizaje reducido.

H3b mantiene el modo de continuidad exacta como predeterminado del
laboratorio de transición. El modo explícito `learningMode:'reduced'`
integra la exposición de cada habilidad desde los tramos efectivamente
ejecutados, con la fisiología de antes de cada minuto como fuente de
calidad. Desentrenamiento: suma geométrica de las tasas de decaimiento
existentes, con suelo de memoria y saturación del contador idle.
La equivalencia matemática no significa igualdad bit a bit.
Práctica al 100%: bloques de hasta diez minutos alineados al reloj,
cuadratura trapezoidal de calidad y multiplicador de memoria constante
durante el bloque; ambos son aproximaciones. Práctica parcial: usa la
recurrencia exacta de aprendizaje y atención de esos minutos, sin
crear minutos de habilidad inexistentes. Perfil básico: congelado.
Sin actividad de habilidad no se genera aprendizaje nuevo.

El registro almacena las habilidades, memoria e idle resultantes antes
de publicar el lote. Al promover no se repite práctica ni se reconstruye
historia ficticia; conserva identidad, economía, posición, necesidades,
agenda, perfil e historia anterior. Sigue sin sesiones sociales nuevas.
Los tests del modo exacto y el benchmark sin aprendizaje permanecen.

Calibración local: 90 tramos variados, presupuesto provisional 0,08
puntos por habilidad/memoria; también práctica parcial exacta, idle
hasta saturación, bloques partidos y promoción. El job dedicado ejecuta
dos replays de 100 individuos durante 28 días, uno con habilidades
iniciales no nulas y otro desde cero. Cada día promueve y compara con
la referencia detallada, vuelve a despromover SU propio estado, sin
resetear errores desde la referencia. Exige igualdad del resto de
campos, contadores idle y totales de recursos, y mide error máximo,
medio y por habilidad. Presupuesto provisional observado: 0,5 puntos
sobre 100 para habilidad y memoria. No garantiza error acumulado para
cualquier vida, ni equivale a aprobación de diseño por el usuario.
Si se excede, revisar bloques/modelo o conservar el fallback exacto.
Los tiempos de calibración son informativos, no benchmark emparejado.
Cinco pruebas adicionales, gate 744. No activar en el motor actual.
Siguiente: revisión de calibración, benchmark emparejado incluyendo
cápsulas/aprendizaje y política dinámica de pin/histéresis.

## H3c — política dinámica con histéresis y cohorte sincronizada

El audit H3b (PR 49663521280, job 152968293911) aceptó las dos
calibraciones independientes de 28 días, 8.400 observaciones de habilidad
cada una: máximo error de habilidad/memoria 0,009284/0,009347 con
habilidades iniciales variadas y 0,010191/0,010253 desde cero.
Cero diferencias en idle y en campos no relacionados con aprendizaje.
90 casos locales: máximo error observado de habilidad 0,000392 puntos.
Presupuesto provisional 0,5 puntos; no extrapolar a vidas completas.
El benchmark sin aprendizaje siguió dando ratio tiempo 0,151,
CPU 0,244, RSS pico 0,685 y checkpoint v2 44.595 B. El coste real del
aprendizaje y transiciones todavía requiere comparación emparejada.

La política dinámica consume observaciones comprometidas del reloj
canónico, no reloj propio. La clasificación base H1 determina el nivel
objetivo; la promoción es inmediata. Descender desde LOD1 exige que
el objetivo inferior permanezca elegible durante 60 minutos observados;
desde LOD2 a LOD3, 180 minutos. Son valores provisionales configurables,
no una regla de diseño definitiva. Una nueva percepción/reserva/vínculo
cancela el descenso; un cambio de objetivo reinicia el margen de forma
conservadora. Las dependencias causales tienen tokens distintos por
causa y vencimiento exclusivo, o pin sin vencimiento. Varias causas
pueden mantener al mismo residente detallado: no se libera hasta perder
la última. Se ofrece la próxima frontera de vencimiento/descenso usando
la cola indexada. Todavía se reconstruye esta proyección en cada
observación y se consulta el perceptor actual; H4 sustituirá barridos
por índices y conectará las fronteras a eventos reales.

El laboratorio de transiciones puede aplicar el plan en un minuto
común, promover, reclasificar LOD2/3 y despromover cuando la
representación lo permita. Un pin explícito o una actividad no soportada
mantiene al individuo detallado y se informa como bloqueo; no se pierde
su estado ni se falsea su nivel. Las adiciones de plantillas se preparan
en un pool privado. El avance híbrido procesa todos los individuos
independientes a una frontera común, usando el motor detallado para
LOD1 y el compacto para LOD2/3. Valida tiempo y conservación de
población, devuelve informes normalizados y conserva informes completos
del detallado; un fallo no publica resultados parciales. La política y
el registro son aún laboratorios, no se incorporan al reloj o save real.
No se simulan encuentros compartidos ni se atribuye conocimiento privado
al jugador por un pin. La observación de cercanía debe proceder de una
fuente canónica; en las pruebas procede del motor de referencia.

Seis pruebas: solapamiento y expiración de dependencias, contacto que
cancela descenso, validación atómica de observaciones, cohorte mixta de
100 residentes (2 detallados / 98 compactos), promoción causal y descenso,
y rechazo de planes obsoletos o fallo monetario sin commit parcial.
Gate 750. Próximo H3d: benchmark emparejado con aprendizaje, cápsulas,
transiciones y mezcla real; después H4: índice espacial compartido,
promociones antes de reservas, efectos entre habitantes y validación
integrada de la ciudad. No activar ni prometer rendimiento urbano.

## H3d — comparación de población mixta con aprendizaje y cambios de nivel

H2/H3b quedó validado en #142, 744 pruebas / 144 comprobaciones de
sintaxis, push 49663510608 y PR 49663521280, con los ocho fingerprints
ordinarios iguales y las dos calibraciones de 28 días aceptadas. Fusionado
en main 882e76daa13481f430eaf525e1531a1607d103cf sin activar el motor
híbrido. H3c #143 (CI 49664869312 y 49664828771) falló cuatro pruebas:
al extraer stageCompact se calculaba la cápsula de continuidad
actualizada pero no se publicaba. El arreglo guarda la cápsula junto
al registro y su anchor; no relajar comparaciones idle/learning ni
presupuestos. Nueva regresión de avance compacto + mixto, promoción
y lectura diagnóstica no mutante.

Ejecutar: node scripts/compare-hybrid-cohort.mjs --npcs=100 --pairs=5 --repeats=3 --days=7

H3d mide el laboratorio sincronizado con aprendizaje reducido y
cápsulas reales. Ambos modos usan el mismo registro y las mismas
identidades/agendas, experiencia inicial y cuatro fronteras de seis
horas. Referencia: todos detallados. Mixto: clasificación inicial
derivada del barrio real; después, grupos temporales rotativos de
habitantes que requieren detalle, con ascensos, descensos y
reclasificaciones LOD2/3. Las fronteras y planes son un escenario
controlado, no observaciones espaciales o sociales integradas.
Se cronometra la aplicación del plan y el avance; no fixture,
generación del plan, hashing ni verificación. Cinco parejas de
procesos independientes alternados, tres repeticiones, misma máquina.
Se comparan huellas comunes de informes y estado no aproximado
(incluye idle exacto), y por separado las diferencias de habilidades
y memoria (presupuesto provisional 0,5). Se informan minutos por
nivel, transiciones, fronteras y bloques de práctica.

Medir CPU, RSS pico, RSS/heap post-GC con la representación final
viva. JSON diagnóstico de representaciones incluye cápsulas, actores
detallados, agenda codificada y pins; no es un guardado ni incluye
un mundo social completo. El lector diagnóstico reconstruye una copia
detallada sin cambiar LOD ni propiedad. Replay separado de siete días
verifica todas las fronteras, informes y campos no aproximados;
cada representación continúa con sus propias habilidades, sin reset.
Tres pruebas nuevas; gate 753. La comparación anterior de H2 no
incluía estos costes. No declarar un nuevo factor de velocidad hasta
obtener el audit; todavía falta H4 (percepción, índice espacial,
reservas y efectos causales compartidos).

## H4a — índice espacial con anchors de ruta

H3d audit 49665775465 / 152976300396: 100 individuos independientes,
cuatro fronteras de seis horas, tiempo mediano 248,628 / 70,041 ms,
ratio emparejado 0,279 (0,262–0,299), CPU 0,407, RSS pico 0,813,
heap post-GC 1,042 (ligero aumento), JSON diagnóstico 204.177 / 94.789 B.
Se simularon 134.640 de 144.000 actor-minutos en compacto, 18 ascensos,
110 descensos (incluye iniciales), 20 reclasificaciones. Replay de
siete días: 28 fronteras, 1.008.000 actor-minutos, 162 ascensos,
254 descensos, 164 reclasificaciones; error máximo de habilidad
0,005947 y memoria 0,005963 sobre 100, sin divergencia restante.
No incluye percepción real ni interacciones entre residentes.

H4a introduce un índice independiente de ubicación. Lugares públicos
y viviendas privadas tienen buckets distintos; el portal compartido
no da acceso a otra vivienda. Viajeros a pie se registran en la
envolvente de aristas y nodos de su ruta; consulta solo candidatos
de arista/nodo compatible y calcula su posición física en el minuto
observado. Aplica la distancia y regla peatonal canónicas, incluyendo
80 m y exclusión de vehículos. Puede avanzar el minuto del índice
sin reemplazar anchors estacionarios ni rutas en curso. El heap
de llegadas obliga a reconciliar rutas vencidas; un cambio de ruta,
cancelación, salida o llegada exige un anchor nuevo del propietario.
La alimentación de cambios debe ser autoritativa; el índice no puede
adivinar cambios omitidos antes de una llegada. Es un laboratorio
con roster fijo, no la persistencia del mundo. Actualización por lote
valida antes de publicar; restaura plazos si falta una llegada.
Consulta ordenada por roster, agrupación estacionaria para futuros
encuentros; todavía no decide consentimiento ni cambia social matching.

Un adaptador del registro híbrido expone geometría sin promocionar
ni materializar aprendizaje/agendas. La prueba de 100 individuos
compara percepción y grupos en 97 observaciones de un día real,
incluye recarga a mitad del día; genera el feed de cambios mediante
barrido canónico para verificación, no contabilizar ese barrido como
ahorro. Cinco pruebas, gate 758. El índice aún no sustituye al
perceptor de producción; siguiente H4b: publicar cambios desde
despachos reales y reservas, combinar consulta espacial con decisión
de consentimiento y promoción previa, medir coste de mantener índice
y consultas, conservar privacidad, orden, historiales y rollback.

## H4b — conversaciones compartidas entre representaciones

H3c/H3d se fusionó en main 98f5bf9f0622774be96ca6738e0bd0cc6a3113ab
tras CI exacto 49665775465: 753 pruebas / 148 comprobaciones de sintaxis,
auditoría mixta y huellas semánticas anteriores iguales. H2/H3b
desplegado en 882e76daa13481f430eaf525e1531a1607d103cf. H4a pasó
las primeras validaciones de gate; esta revisión añade integración
experimental sin cambiar el planificador de producción.

El registro se inicializa desde un mundo canónico fresco con
NPC social activado, sin sesión previa, invitación ni contacto del
jugador, y conserva el roster fijo, política y relaciones. Cada
frontera social canónica de 15 minutos ejecuta los individuos
detallados o compactos. Las sesiones activas se resuelven como
pares detallados, verificando los minutos de ambos. Al finalizar
se aplican las funciones canónicas de historial y contacto
recíproco. El índice recibe cambios de geometría derivados de los
resultados staged de los propios despachos (no un barrido de otro
mundo ni reconstrucción de habilidades/agendas). Se comparan
geometrías en el conjunto ya avanzado; no es aún un feed en cada
frontera individual ni se elimina el barrido de 15 minutos.

Los grupos de ubicación del índice filtran ocupados/cooldown,
usan autonomousLeisureWindow y el matcher canónico. La vista
compacta de consentimiento no materializa aprendizaje. Solo los
elegidos se promueven, se revalida disponibilidad de ambos y se
preparan sus actividades con el motor detallado. Los dos
participantes quedan pinzados hasta completar la reserva. Se
reutilizan las funciones canónicas de apertura, preparación,
cierre y relaciones; los comandos públicos siguen prohibiendo
crear conversación sin encuentro. El callback de consulta del
índice se ejecuta en una actualización reversible: si falla
consentimiento/preparación, se restauran anchors, llegadas, minuto
y métricas. Ningún residente, historia o reserva se publica
antes de que toda la frontera sea válida. Las relaciones nuevas
se registran solo por conversación efectivamente completada.

Cuatro pruebas adicionales: conversación de cuatro individuos
en dos pares mixtos y pins, rollback de índice ante fallo tras
llegada, overflow monetario con rollback global, día de 100
residentes con comparación de cada frontera canónica de
percepción, sesiones, historial, relaciones, posición, economía,
necesidades, idle y errores de aprendizaje. Gate 762.
El laboratorio no avanza a Alex, no implementa encuentro con el
jugador, iniciativas, otras dependencias compartidas ni persistencia
mixta. Mantiene cadencia social de 15 minutos y solicitudes de
nivel controladas; no afirmar rendimiento urbano. Siguiente:
validar CI, medir coste de este conjunto, conectar percepción
y reservas del jugador, y reducir materializaciones de las
fronteras sociales sin perder consentimiento ni historial.

## H4c — coste real del núcleo social y política de detalle observada

H4b #144 superó CI exacto 49667707216 y 49667694116: 762 pruebas,
152 comprobaciones de sintaxis y paridad semántica de todos los
benchmarks/soaks/observaciones anteriores. Día social de 100 individuos:
96 fronteras, 24 conversaciones iniciadas y completadas, 47
promociones por reserva, 446 cambios de geometría, 3.883 consultas
de consentimiento y 24 comprobaciones del matcher. 140.415 de
144.000 actor-minutos compactos, 52 aristas de relación; error
máximo de habilidad/memoria 0,001577242/100. Fusionado en
ef04e619dc7e3eefeda2e61643964a068a476eee sin activar el motor.

Se añade un adaptador de observación a la política H1/H3c para
consumir contactos del índice reconciliado, sin volver a explorar
todas las posiciones. Valida pertenencia y unicidad de IDs.
Reservas, vínculos, conocimiento previo y dependencias conservan
la clasificación existente; la lista de contactos no descubre
nombres ni da acceso a información privada. La ruta canónica
por defecto sigue usando su perceptor original. El laboratorio
usa metadatos de roster/relaciones, no una copia de todos los
actores. Todavía recorre IDs para clasificar el detalle.

Ejecutar: node scripts/compare-indexed-social.mjs --npcs=100 --pairs=5 --repeats=3 --days=7

Dos modos de la misma cohorte indexada: todos detallados frente
a mixto. Ambos reciben la misma trayectoria real del jugador
precalculada por el motor individual, consultan el índice,
evalúan la política dinámica (60/180 minutos de gracia), aplican
el plan y ejecutan las mismas fronteras sociales. El control
mantiene deliberadamente todos los NPC detallados. Se incluyen
en el cronómetro índice, política, transiciones, consentimientos,
reservas, contactos, avance y relaciones; excluye generación
de trayectoria y fixture, hashing y comprobaciones. Se mide
la misma carga social de NPC, no se compara un mundo con Alex
contra otro sin Alex. Cinco parejas alternadas de procesos
nuevos y tres repeticiones. Huella exacta de informes comunes,
planes solicitados, contactos, sesiones, relaciones y campos
no aproximados; aprendizaje y memoria se comparan por separado
con presupuesto provisional 0,5/100. RAM de proceso con
registro, índice, política y cápsulas vivos. JSON diagnóstico
incluye representaciones, agendas y estado social, no el índice
derivado ni un guardado de producción.

Replay de siete días contra el mundo canónico, cada 15 minutos:
comprueba también la trayectoria real de Alex, igualdad de
planes derivados, percepción, consentimientos ejecutados,
historial/relaciones, ubicación, economía, fisiología, idle y
totales de recursos. El mixto conserva su propio aprendizaje
sin resembrar; solo el oráculo canónico recarga partidas cada
día. No hay persistencia del mundo mixto ni encuentros con
Alex. Tres tests adicionales, gate 765; auditoría dedicada.
Si hay regresión de coste, perfilar las materializaciones,
la copia de plantillas y los chequeos sociales antes de cambiar
la cadencia. No extrapolar a 1.000 NPC ni atribuir al motor
urbano un ahorro no medido.

## H4d — anchors de sueño tranquilo entre fronteras sociales

Auditoría H4c #145, head c7fd4ebf499e36810f2ec5cfa9bd825376e99d6e,
PR 49669584962 / job 152989800819: en la misma cohorte indexada,
1.236,323 ms detallado / 483,594 ms mixto por día, ratio emparejado
0,391 (0,369–0,403), CPU 0,469. RSS pico 1,064, RSS post-GC 1,099 y
heap post-GC 1,046: aumentos reales, no ahorro de RAM. JSON diagnóstico
219.723 / 102.544 B. 134.235 de 144.000 actor-minutos compactos, 24
conversaciones y 9.640 fronteras compactas. Replay de siete días:
672 fronteras sociales, 313 conversaciones, 414 aristas, 919.605 de
1.008.000 actor-minutos compactos, 201.600 observaciones de habilidad,
error máximo 0,005814148/100; paridad canónica de los demás campos,
informes, planes y percepción. El coste de generar la trayectoria de
Alex y sus interacciones no está incluido. Gate inicial 765 pasado;
CI ordinario completo aún en curso al crear esta rama.

Primer recorte de materialización: modo opt-in deferQuietSleep, solo
registro indexado con aprendizaje reducido. Un sueño estacionario
compacto sin práctica, secundarias, ingreso, coste ni incidentes
retiene un anchor y la frontera estricta de fin de actividad,
medianoche o límite semanal. Solo iniciar si quedan al menos dos
observaciones interiores; cada frontera emite sus minutos de sueño
sin recalcular fisiología ni aprendizaje. La geometría continúa
correcta; el consentimiento descarta el durmiente sin leer necesidades
obsoletas. Antes de promover, pinzar, leer el estado, cambiar los
efectos del catálogo o alcanzar la frontera, se proyecta el tiempo
pendiente con las reglas fisiológicas exactas y decay reducido. Una
lectura diagnóstica no modifica la representación. Las liquidaciones
de medianoche y el fin del sueño pasan por el kernel ordinario, sin
repetir el informe histórico. Si cambia un descriptor, se usa el
snapshot anterior para el tiempo transcurrido. Los anchors son parte
de los registros privados, no se guarda un segundo reloj.

Se conserva el rollback de la frontera completa; no se publican
anchors si otro actor o reserva falla. Cinco pruebas, gate 770:
lectura/promoción, medianoche y fin, fallo monetario tardío, cambio
de descriptor, comparación emparejada y replay. El benchmark
mide el mismo modo mixto, con/ sin anchors; requiere mismos
planes/contactos/historias/informes/campos no aproximados y diferencias
de aprendizaje menores que 1e-8 en el día emparejado. Mide despachos,
deferidos y materializaciones en el avance (no incluye las lecturas
diagnósticas externas; el tiempo de promoción sí entra en el
cronómetro). Replay 100/7 días contra el mundo canónico.
No atribuir ahorro a reducir llamadas sin comprobar CPU/RAM:
#140 mostró por qué. Sigue habiendo un recorrido de residentes por
frontera social, no hay todavía cola global persistente de todos
los NPC ni interacción de Alex/guardado híbrido. No activar el modo
por defecto. Si no mejora el coste real, aparcar y perfilar antes
de ampliar a trabajo, viajes u otros efectos.

## H4e — anchors de trabajo remunerado sin duplicar salario

H4d #146 se fusionó en c97f095961cd3817300cd5e1658c97ac22acaf4e
tras CI 49670352796/49670326856: 770 pruebas, 156 comprobaciones
de sintaxis, todas las huellas previas iguales. Audit 152992501171,
mismo motor mixto: 373,139 a 349,742 ms/día, ratio emparejado 0,940
(0,912–0,956), CPU 0,895, RSS pico 0,983 (rango cruza 1), heap 1,006.
9.640 a 8.138 despachos compactos MÁS 751 liquidaciones de anchor;
1.502 slices diferidos. Replay de siete días, 313 conversaciones,
11.038 slices diferidos y huella común idéntica. No ahorro de RAM
demostrado, ni activación en partidas. H4c desplegado 32c97486.

H4e añade un opt-in separado deferQuietWork. El trabajo estacionario
sin habilidad, secundaria, coste ni incidente es incompatible con
la conversación de ocio autónoma. Se anclan necesidades y
desentrenamiento, NO el saldo. Cada slice de 15 minutos liquida
salario y carry mediante settlePaidMinutes, genera su ledger
exacto y deja el dinero en el minuto de la lease. El minuto del
registro fisiológico queda anclado; nunca confundir ambos campos
en inspectRepresentations, que sigue siendo solo diagnóstico.
Antes de leer, promover o ejecutar una frontera ordinaria se
materializan necesidades e idle con el descriptor anterior,
sin volver a pagar. El catálogo debe tener salario positivo,
lugar de trabajo canónico y efectos escalares válidos.

La frontera estricta incluye fin de actividad, medianoche,
límite semanal y primera caída de hidratación por debajo de
30 puntos cuando se activa bebida automática. El kernel
ordinario ejecuta toda frontera que pueda contener el cruce,
incluido el minuto de bebida, nunca se anticipa ni se omite.
Política de hidratación desactivada conserva su semántica.
Una modificación de tarifa o efectos reconcilia primero la lease
con su snapshot y el saldo ya abonado. Overflow y otros errores
descartan todo el lote, conservan saldo, reloj, reservas y anchors
anteriores; el salario no se anticipa a un evento futuro.
Ascenso/pin/readActor y vistas públicas proyectan al minuto actual.
No se permite usar este criterio de disponibilidad en un futuro
encuentro secundario con Alex sin una barrera de materialización.

Seis pruebas nuevas: fracción salarial con tarifa no divisible,
promoción y lecturas, cruce estricto de hidratación, medianoche
y cambio de tarifa/efectos, overflow tardío de un trabajador
compacto y rechazo de descriptores no soportados, más comparator
y replay cortos. Gate 776. Audit dedicado 100 NPC / cinco pares
alternados, tres repeticiones, compara sleep-only contra
sleep+work, no contra detallado, para aislar el coste incremental.
Conserva huella de todos los informes/planes/contactos/historias,
contadores idle y error de aprendizaje <1e-8 entre los dos
modos reducidos; replay de siete días contra canónico. Contar
liquidaciones diferidas además de despachos evitados. No activar
por defecto ni afirmar ahorro antes de la medición. Queda el
barrido por frontera de 15 min, interacción con jugador,
persistencia híbrida y escala >100 habitantes.

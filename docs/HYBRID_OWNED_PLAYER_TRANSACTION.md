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
`unsupported:true`. Sin fallback automático, reintento tras error de
invariante ni UI. Pendiente: fallback canónico explícito antes del commit,
materialización selectiva, guardado/recarga y latencia real. La proyección
O(N) por prefijo y el fork del índice O(N) por ventana son decisiones de
corrección, no una optimización: no extrapolar Scale C a este adaptador.
No activar producción.

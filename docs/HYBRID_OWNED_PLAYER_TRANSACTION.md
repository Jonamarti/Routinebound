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

Este corte acepta como máximo una frontera social por comando. Solicitudes
multifrontera, iniciativa y otros comandos fuera de la lista se rechazan
antes de staging con `unsupported:true`. No hay fallback automático ni
reintento después de un error de invariante. La UI todavía no usa esta API.
Pendiente: multi-frontera atómica, iniciativas, clasificación del fallback
canónico precommit, materialización selectiva, guardado/recarga híbrida y
latencia real. El coste O(N) de la proyección por comando y la validación
mundial son intencionales en esta fase de corrección: no extrapolar la
auditoría Scale C a este adaptador. No activar producción.

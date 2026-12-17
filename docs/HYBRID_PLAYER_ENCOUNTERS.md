# #152 I2a — conversaciones del jugador en sombra

La nueva API experimental `applyIndexedPlayerCommand(world, command)` proyecta
un mundo canónico **desde las representaciones propias del laboratorio**.
Solo toma del mundo externo el jugador y metadatos de roster; reemplaza
todos los registros de NPC, política, relaciones y encuentros con datos del
registro. Ejecuta las reglas existentes de consentimiento/cancelación,
sin un segundo planificador. Publica únicamente el NPC afectado, su pin,
historial y relaciones tras validar el resultado de cero minutos. Rechazos
no cambian el registro. Las copias devueltas son diagnósticas, no guardados.

`advanceIndexedBoundary` exige el mismo prefijo real de Alex y su contacto
compartido; liquida historia una vez, primero la del jugador y después las
de NPC. Excluye el interlocutor de nuevas reservas NPC y conserva la
actividad principal en conversaciones secundarias. No adopta estados de
actores del oráculo ni crea contactos en la lectura. La vía de benchmark
fija conserva su contrato anterior y rechaza interlocutores activos.

Es todavía una implementación **en sombra**, con proyección completa O(N)
para reutilizar las reglas de consentimiento existentes. No es una prueba
de rendimiento de integración. No hay commit único Alex/registro a través
de comandos arbitrarios ni flag, guardado híbrido o UI. El próximo corte
debe mover el despacho de Alex, comprobación de oferta, registro/índice,
pool y publicación bajo una transacción única, sin materializar todos los
NPC para cada interacción y sin consumir efectos del oráculo. El gate incorpora casos de evento durante conversación secundaria (pausa,
recarga canónica y reanudación), final simultáneo de Alex y una pareja NPC,
y cancelación selectiva con rechazo de un NPC ocupado y copias diagnósticas
separadas. La CI del nuevo commit debe confirmar estos contratos. Sigue
pendiente el rollback tardío del mundo completo y el guardado del registro.
No activar por defecto.

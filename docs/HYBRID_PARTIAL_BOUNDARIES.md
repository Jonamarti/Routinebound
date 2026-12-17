# #152 I1b — prefijos de la transacción canónica

El laboratorio experimental expone `advanceIndexedBoundary(playerResult)`.
Consume el minuto efectivo, elapsed y el motivo de parada de la transacción
de Alex, no sus NPC ni un reloj paralelo. No sustituye executeMinuteCommand.
Solo acepta un prefijo hasta la siguiente frontera social absoluta de 15
minutos. Un resultado de cero minutos no ejecuta ni publica nada.

La reserva entre NPC conserva sus participantes detallados mientras dure.
La historia y relaciones se liquidan una sola vez cuando se alcanza su
fin real. No se proponen encuentros nuevos en minutos intermedios ni si el
resultado canónico paró por evento, comida, horizonte o invitación pendiente.
Un tramo irregular materializa las leases de sueño antes de avanzar; se
conserva el camino original de 15 minutos para benchmarks existentes.

I1b sigue siendo sombra: no acepta encuentros de Alex ni resultados con
historial de esos encuentros. No resuelve consentimiento por sí solo;
recibe la disposición del motor canónico. La transacción pública sigue
siendo canónica. No hay flag, formato de guardado ni persistencia del
registro. El siguiente corte debe separar la liquidación privada de la
decisión de Alex y reserva de NPC bajo un único commit, con rollback
conjunto. No activar ni ampliar NPC por defecto.

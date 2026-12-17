# #151 — Escalabilidad experimental
Esta auditoría no activa el motor híbrido ni cambia los guardados públicos.
Parte de la rama Scale B y utiliza el mundo canónico integrado, no clones de
actores independientes. El observador Alex se avanza por separado; la
integración jugable, el guardado híbrido y las latencias de UI siguen en #152.

## Ejecución reproducible
Node 22. En un único runner de rendimiento:
`node scripts/audit-scale.mjs --kind=performance --repeats=3`.
Cohortes 100/250/500/1000, días 1/7, modos detallado/mixto/diferido
(con reutilización privada de agendas en los tres); cada repetición en un
proceso nuevo, alternando orden. Huella común exacta entre modos y huellas
de aprendizaje exactas dentro del mismo modo. Se mide el núcleo (despacho,
índice, decisiones sociales y cambios de detalle) sin hashing/fixture;
la RSS pico incluye toda la ejecución y verificaciones. Percentiles de
fronteras de 15 minutos, no latencia de interfaz. JSON diagnóstico de
representaciones, no una partida guardable. Los presupuestos de #151 se
informan, no se cambian ni se convierten en gates de hardware.

El oráculo independiente se ejecuta por cohorte:
`node scripts/audit-scale.mjs --kind=oracle --npcs=250`.
Compara siete días completos en cada frontera con el mundo canónico,
informes de recursos y hechos sociales, estado exacto salvo el aprendizaje
acotado previamente a 0,5 puntos, y recarga canónica diaria. Incluye
tamaño/tiempo de serialización y recarga y ocupación real muestreada a
15 minutos de los sectores habilitados. Excesos de capacidad se reportan,
no se ocultan ni se interpretan como admisión validada; los picos entre
fronteras requieren auditoría adicional si son relevantes.

Los logs SCALE_ENV, SCALE_SAMPLE, SCALE_CASE y SCALE_ORACLE son evidencia
del SHA y máquina concreta. No declarar 1000 residentes viables antes
de revisar resultados, errores, ocupación y límites de memoria. Mantener
el gate funcional ordinario; el workflow largo es exclusivo de la rama
de auditoría o ejecución manual.

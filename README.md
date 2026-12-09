# Routinebound: Life After Tomorrow
Simulador vital incremental de futuro cercano ficticio. El mundo cambia; tú decides cómo vivir.

Node 22+: `npm start` y abrir http://localhost:8080. `npm test` ejecuta pruebas sin dependencias; `npm run gate` ejecuta las comprobaciones obligatorias de CI (Node 22).
[Diseño](docs/DESIGN.md). Publicación: Settings > Pages > GitHub Actions, workflow CI (main: test → package → deploy). El prototipo no contiene aún la economía ni política completas. Licencia pendiente.

## Desarrollo
La entrada principal abre el motor granular (`minute.html`). El prototipo horario sigue disponible en `hourly.html`; `?debug=1` en la entrada principal abre su depuración, con F2 o DEV. [Manual de depuración](docs/DEBUG.md). Los tres guardados (granular, horario y depuración horaria) son independientes; no se migran partidas antiguas. La alimentación doméstica granular puede activarse desde Economía para probar el menú automático; mientras esté desactivada, sigue vigente el coste directo. Los viajes duran provisionalmente 30 minutos.

Engineering rules: [docs/ENGINEERING.md](docs/ENGINEERING.md).

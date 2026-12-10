# Routinebound: Life After Tomorrow
Simulador vital incremental de futuro cercano ficticio. El mundo cambia; tú decides cómo vivir.

Node 22+: `npm start` y abrir http://localhost:8080. `npm test` ejecuta pruebas sin dependencias; `npm run gate` ejecuta las comprobaciones obligatorias de CI (Node 22).
[Diseño](docs/DESIGN.md). Publicación: Settings > Pages > GitHub Actions, workflow CI (main: test → package → deploy). El prototipo no contiene aún la economía ni política completas. Licencia pendiente.

## Desarrollo
La entrada principal abre el motor granular (`minute.html`). El prototipo horario sigue disponible en `hourly.html`; `?debug=1` en la entrada principal abre su depuración, con F2 o DEV. [Manual de depuración](docs/DEBUG.md). Los tres guardados (granular, horario y depuración horaria) son independientes; no se migran partidas antiguas. Las partidas nuevas del navegador empiezan con alimentación doméstica automática. En Economía se puede ajustar el presupuesto y el tamaño de lote, cambiar al modo manual y realizar compras, almacenamiento y cocina. Los guardados granulares anteriores sin inventario conservan el modo de coste directo hasta activarlo expresamente. Las partidas nuevas del navegador usan la red peatonal por defecto, con distancias, posición en ruta, cambio de destino y estimación de llegada. Los guardados anteriores sin red peatonal mantienen sus desplazamientos fijos hasta actualizarlos explícitamente desde Más. La bicicleta se compra en el comercio (Economía) y solo está disponible donde se ha aparcado. Puede usarse manualmente desde el mapa. Las rutinas y compras automáticas eligen bicicleta cuando está junto al personaje y ahorra tiempo; si no está disponible, caminan. En Más puedes configurar que las rutinas vayan siempre a pie. Los bloques flexibles reservan la salida necesaria para llegar a la siguiente obligación de trabajo o sueño.

Engineering rules: [docs/ENGINEERING.md](docs/ENGINEERING.md).

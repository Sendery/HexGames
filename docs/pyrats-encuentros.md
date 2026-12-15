# La Isla del Tesoro Rateril: encuentros

Un encuentro es un **mapa propio** de HexGames, anclado a una casilla del mapa general. No comparte la escala ni las coordenadas del mapa general. Se incluye en el mismo JSON de aventura, junto con su cuadrícula, ilustración y anotaciones.

| Encuentro | Ancla en la isla | Fase que lo desbloquea |
| --- | --- | --- |
| Desembarco · El embarcadero | 3,8 | 1 |
| Hallazgo del mapa · Pozo de las Botellas | 5,6 | 2 |
| Sendero peligroso · El puente colgante | 8,5 | 3 |
| Cueva misteriosa · Cámara del tesoro | 11,3 | 4 |

## Uso

- Importa el JSON de la isla en HexGames. En **Mapa → Encuentros**, puedes seleccionar uno de la lista o seleccionar su casilla ancla en el mapa y usar el acceso contextual.
- La vista previa del máster no cambia la mesa. **Abrir en la mesa** cambia el tablero activo para los clientes, incluido el proyector; funciona cuando la fase correspondiente ya está revelada. **Volver a la isla en la mesa** restaura el tablero general.
- En el propio editor, selecciona una casilla del mapa padre e importa el JSON independiente para añadir otro encuentro. Para sustituir un encuentro, importa un objeto que incluya el mismo ID y el mapa modificado. Dibuja o edita el terreno en el editor de HexGames con el mapa hijo abierto como proyecto independiente y vuelve a importarlo; la vista previa no es un segundo editor de terreno.
- El jugador puede seguir la mesa o inspeccionar un encuentro ya desbloqueado sin cambiar la mesa. El área privada, el mapa y arte de encuentros no desbloqueados y los textos de máster no salen en la vista de jugador. La ilustración visible no debe contener texto privado incrustado.
- Cada tablero conserva por separado la posición de las fichas, turnos, puntos de vida, puertas y cofres, botín y acta mientras corre el servidor. No hay un traslado automático de inventario o puntos de vida entre encuentros distintos; el máster prepara las fichas de cada tablero.

## Interfaces

- **MCP de máster:** `list_encounters`, `get_encounter`, `save_encounter`, `delete_encounter`, `select_encounter` (`mode: "preview" | "play"`, `encounterId: string | null`). El estado de juego y efectos responde al encuentro activo.
- **PyRats máster:** POST `/api/play/encounter` con `{encounterId}` y la clave temporal de partida. Devuelve `ok`, `state` y `activeEncounterId`.
- **Jugador:** GET `/api/table/state`, GET `/api/table/encounter/:id`, GET `/api/table/image?encounter=<id>&k=<imageKey>`, y MCP `inspect_encounter` para datos permitidos. El tablero activo y la visita privada no son acciones del jugador sobre el estado de mesa.
- **Observador de proyección:** GET `/api/projection/state`; incluye `board.encounterId` (nulo para la isla), medidas, tamaño y orientación de hexágono, posiciones públicas de héroes y casillas exploradas, y efectos recientes. No transmite ilustraciones ni notas del máster. La misma capacidad de observador dura entre mapas de esta aventura; se revoca al rotar la sala o abrir otra aventura.

## Ensayo reproducible

```powershell
node --import tsx scripts/encounter-rehearsal.ts ./Isla-encuentros-ilustrados.json ./encounter-play-log.json
```

El ensayo abre un servidor aislado, juega mediante el MCP y lo detiene al terminar. Las tiradas son reales: los resultados y la longitud del acta varían en cada ejecución. El ensayo del 13 de diciembre produjo 121 registros y cerró los cuatro encuentros. Verificó la separación de caminos, un combate, una puerta cerrada, fuerza, búsqueda, apertura, recogida, vuelta a tableros ya jugados, ausencia de datos privados en jugador y recepción de tres efectos en el observador.

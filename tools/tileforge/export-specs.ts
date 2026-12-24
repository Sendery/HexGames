/** Write the catalogue as JSON for the renderer: `npx tsx tools/tileforge/export-specs.ts specs.json`. */
import { writeFileSync } from 'node:fs';
import { BOARD_OBJECTS, TILES } from '../../services/tiles/catalog';

writeFileSync(
  process.argv[2] ?? 'specs.json',
  JSON.stringify({
    tiles: TILES.map(({ id, corners, features, scene }) => ({ id, corners, features, scene })),
    objects: BOARD_OBJECTS.map(({ id }) => ({ id })),
  })
);

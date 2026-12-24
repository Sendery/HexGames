# Tile boards: how the pieces fit

Everything needed to design a board without looking at a single picture. The source of truth is `services/tiles/catalog.ts`; the tables below are written by `npx tsx tools/docs/make-tiles-doc.ts`. Agents get the same data from `list_board_catalogue`.

![Every family of tiles](tiles/catalogue.jpg)

## The rules

**Corners.** A tile has 6 corners, and each corner has one terrain. On pointy boards corner `i` points at `30 + 60·i` degrees, clockwise from the right. On flat boards everything is turned 30 degrees back.

```text
            corner 4                 corner 4 = top
          /          \
  corner 3            corner 5       edge 0: corner 0 → 1, lower right neighbour
     |                    |          edge 1: corner 1 → 2, lower left
     |                    |          edge 2: corner 2 → 3, left
  corner 2            corner 0       edge 3: corner 3 → 4, upper left
          \          /               edge 4: corner 4 → 5, upper right
            corner 1                 edge 5: corner 5 → 0, right
```

**Edges and sockets.** Edge `i` goes from corner `i` to corner `i+1` and faces neighbour `i`; the opposite edge is `i+3`. Its socket reads `terrainA>terrainB`, plus `+path`, `+river`, `+rampart`, `+tunnel` or `+hall` when one crosses it. **Two tiles fit when one socket is the other reversed**: `grass>sand` fits `sand>grass`, and `grass>grass+path` fits itself.

**Rotation.** Rotation `k` (0 to 5) moves corner and edge `i` to `i+k`, 60 degrees clockwise each. All tiles can be turned: the light is calculated afterwards, so shadows always agree.

**Blending.** A tile mixes two terrains at most, and only a terrain with its neighbour in this tree:

```text
grass ─┬─ forest
       ├─ sand ───── water
       ├─ temple ─── abyss
       ├─ swamp
       ├─ snow ───── ice
       ├─ peaks
       └─ cave ──┬── rock
                 ├── lava
                 └── dungeon ── wall
```

To go from forest to water you need grass and sand in between. Painting, sketches and the generator add those steps by themselves.

**Lines** always cross an edge in the middle, so any path meets any other. Each kind needs its own ground on both corners of the edge:

| Line | Runs through | Good for |
| --- | --- | --- |
| `path` | grass | Roads. Over a river it becomes a bridge, through a city wall it becomes a gate |
| `river` | grass | Water from a spring to the beach |
| `rampart` | grass | City walls, forts, borders |
| `tunnel` | rock | Corridors between caves |
| `hall` | wall | Corridors between dungeon rooms |

**Mouths.** A corridor opens into a room through a tile that mixes floor and solid ground and carries the corridor on one of its solid edges (`tunnel-mouth-side-0`, `hall-mouth-half-1`...). There is one for every pattern and edge, so any corridor can reach any room.

## Make a board

| I want | Do this |
| --- | --- |
| A finished board | `create_tile_board` with `theme` and, if you want to repeat it, `seed` |
| My own design | `create_tile_board` with `sketch` |
| Change an area | `paint_board_terrain`: the tiles around it adapt |
| Dig a corridor, raise a city wall, trace a road | `draw_board_line` with the hexes in order. Mouths, gates and bridges appear by themselves |
| Set a place on fire, flood it, freeze it | `save_board_zone` |
| A village right here | `list_fitting_tiles` (`tag: "landmark"`), then `place_tile` |
| Check it | `get_tile_board`: one letter per hex, landmarks and `problems` |
| A detailed place inside the adventure | `create_tile_board` with `encounter` |

A sketch has one letter per hex and one string per row; a dot leaves a hole. On pointy boards odd rows are shifted half a hex to the right. Landmarks, paths and rivers claim their hex and the ground around them gives way, so leave a hex between two that need different terrains.

```json
{
  "name": "The hermit's island",
  "sketch": {
    "rows": ["wwwwwwwww", "wwssssssw", "wssggggsw", "wsffggggw", "wssggggsw", "wwssssssw", "wwwwwwwww"],
    "paths": [["5,2", "5,3", "5,4"]],
    "landmarks": { "2,3": "great-tree", "7,1": "treasure", "0,0": "kraken" }
  }
}
```

If something cannot be placed as asked, the answer explains it in `notes`; the board is always valid.

### Structures

**Caverns with corridors.** Draw caves as patches of `c` in a mass of `r` and join them with `tunnels`:

```json
{
  "rows": ["rrrrrrrrrr", "rccrrrrccr", "rccrrrrccr", "rrrrrrrrrr", "rrrccrrrrr", "rrrrrrrrrr"],
  "tunnels": [["2,1", "3,1", "4,1", "5,1", "6,1", "7,1"], ["4,1", "4,2", "4,3", "4,4"]]
}
```

**Dungeons** work the same way with `d` in `k` and `halls`.

**A walled town.** Draw a `rampart` through the six neighbours of a hex and repeat the first one to close the ring. Put `castle`, `town` or `market` in the middle, then draw a `path` from the middle outwards: it opens the gate. Larger rings work too, with several hexes of houses inside.

**Zoomed-out maps.** `peaks` paints mountain ranges, and `city`, `castle`, `lake`, `pyramid` or `dragon-lair` show a whole place on one hex. The `overworld` theme mixes all of them.

![Corridors and city walls](tiles/corridors.jpg)

### Themes

<!-- themes:start -->
| Theme | Name | What it looks like |
| --- | --- | --- |
| `overworld` | Classic RPG | A small continent: coast, forests, mountains, a snowy north, a ruined temple, roads and walled towns. |
| `greenwood` | Deep forest | Dense woods with clearings, a river, paths and hidden places. |
| `islands` | Pirate islands | An archipelago with beaches, palm groves, wrecks and something in the deep. |
| `temple` | Lost temple | Ruins swallowed by the jungle, around a bottomless chasm. |
| `caverns` | Caverns | Caves joined by tunnels, with crystals, pools, a mine and a vein of lava. |
| `dungeon` | Dungeon | Rooms, corridors and doors. |
| `swamp` | Swamp | Stagnant water, dead trees and a witch. |
| `frost` | Frozen north | Snowfields, pines and a frozen lake. |
| `inferno` | Inferno | Islands of rock in a sea of lava. |
<!-- themes:end -->

### Terrains and sketch letters

Movement is the cost to enter; "no" cannot be entered.

<!-- terrains:start -->
| Letter | Terrain | Blends with | Movement |
| --- | --- | --- | --- |
| `g` | `grass` | `forest`, `sand`, `temple`, `swamp`, `snow`, `cave`, `peaks` | 1 |
| `f` | `forest` | `grass` | 2 |
| `s` | `sand` | `grass`, `water` | 1 |
| `w` | `water` | `sand` | no |
| `t` | `temple` | `grass`, `abyss` | 1 |
| `a` | `abyss` | `temple` | no |
| `m` | `swamp` | `grass` | 3 |
| `n` | `snow` | `grass`, `ice` | 2 |
| `i` | `ice` | `snow` | 2 |
| `c` | `cave` | `grass`, `rock`, `lava`, `dungeon` | 1 |
| `r` | `rock` | `cave` | no |
| `l` | `lava` | `cave` | no |
| `d` | `dungeon` | `cave`, `wall` | 1 |
| `k` | `wall` | `dungeon` | no |
| `p` | `peaks` | `grass` | 4 |
<!-- terrains:end -->

## The catalogue

**Plain tiles** are called like their terrain, with variants: `grass`, `grass-2`, `grass-3`...

**Mixed tiles** are called `<parent>-<terrain>-<pattern>`, for example `sand-water-cove`. Each pair of terrains has every pattern, which covers all the ways to share 6 corners:

![The 12 patterns on sand and water](tiles/patterns.jpg)

<!-- patterns:start -->
| Pattern | Corners of the second terrain | Where |
| --- | --- | --- |
| `tip` | 0 | one corner |
| `side` | 0, 1 | two neighbouring corners (one whole edge) |
| `split` | 0, 2 | two corners with one between them |
| `poles` | 0, 3 | two opposite corners |
| `half` | 0, 1, 2 | three neighbouring corners (half the tile) |
| `hookl` | 0, 1, 3 | two neighbouring corners plus one further clockwise |
| `hookr` | 0, 2, 3 | one corner, a gap, then two neighbouring corners |
| `star` | 0, 2, 4 | every other corner |
| `wide` | 0, 1, 2, 3 | four neighbouring corners |
| `fork` | 0, 1, 2, 4 | three neighbouring corners plus the opposite one |
| `pass` | 0, 1, 3, 4 | two opposite edges: the parent terrain keeps two opposite corners |
| `cove` | 0, 1, 2, 3, 4 | all corners but one |
<!-- patterns:end -->

### Paths, rivers and city walls

<!-- roads:start -->
| Tile | Name | Edges | What it is |
| --- | --- | --- | --- |
| `path-end` | Path end | 0 path | The path stops at a small clearing. |
| `path-straight` | Path, straight | 0 path, 3 path | Joins two opposite edges. |
| `path-curve` | Path, wide curve | 0 path, 2 path | Joins two edges with one between them. |
| `path-bend` | Path, tight bend | 0 path, 1 path | Joins two neighbouring edges. |
| `path-fork` | Path, fork | 0 path, 2 path, 4 path | Three exits, evenly spread. |
| `path-tee-left` | Path, junction (left) | 0 path, 1 path, 3 path | A straight path with an exit next to edge 0. |
| `path-tee-right` | Path, junction (right) | 0 path, 2 path, 3 path | A straight path with an exit next to edge 3. |
| `path-trident` | Path, trident | 0 path, 1 path, 2 path | Three neighbouring exits. |
| `path-cross` | Path, crossroads | 0 path, 1 path, 3 path, 4 path | Two paths that cross. |
| `path-hub` | Path, six ways | 0 path, 1 path, 2 path, 3 path, 4 path, 5 path | A plaza with an exit on every edge. |
| `river-spring` | River spring | 0 river | The river is born between rocks. |
| `river-straight` | River, straight | 0 river, 3 river | Joins two opposite edges. |
| `river-curve` | River, wide curve | 0 river, 2 river | Joins two edges with one between them. |
| `river-bend` | River, tight bend | 0 river, 1 river | Joins two neighbouring edges. |
| `river-fork` | River, fork | 0 river, 2 river, 4 river | Two streams join into one. |
| `river-bridge` | Bridge over the river | 0 river, 1 path, 3 river, 4 path | A plank bridge carries the path (edges 1 and 4) over the river (edges 0 and 3). |
| `river-mouth` | River mouth | 3 river | The river (edge 3) sinks into a lagoon behind the beach (edge 0). |
| `rampart-end` | City wall, end tower | 0 rampart | The wall stops at a round tower. |
| `rampart-straight` | City wall, straight | 0 rampart, 3 rampart | Battlements between two opposite edges. |
| `rampart-tower` | City wall with a tower | 0 rampart, 3 rampart | A straight wall with a tower in the middle. |
| `rampart-curve` | City wall, wide curve | 0 rampart, 2 rampart | Joins two edges with one between them. Six of them close a ring. |
| `rampart-houses` | City wall with houses | 0 rampart, 2 rampart | A wide curve with houses sheltered on the side of edge 1. |
| `rampart-bend` | City wall, tight bend | 0 rampart, 1 rampart | Joins two neighbouring edges. |
| `rampart-fork` | City wall, three ways | 0 rampart, 2 rampart, 4 rampart | Three walls meet at a tower. |
| `rampart-gate` | City gate, straight | 0 rampart, 1 path, 3 rampart, 4 path | A gatehouse: the path (edges 1 and 4) goes through the wall (edges 0 and 3). |
| `rampart-gate-curve` | City gate, wide curve | 0 rampart, 1 path, 2 rampart, 4 path | A gatehouse in a curved wall (edges 0 and 2); the path uses edges 1 and 4. |
<!-- roads:end -->

### Corridors

<!-- corridors:start -->
| Tile | Edges | What it is |
| --- | --- | --- |
| `tunnel-end` | 0 | The corridor ends in a small chamber. |
| `tunnel-straight` | 0, 3 | Joins two opposite edges. |
| `tunnel-curve` | 0, 2 | Joins two edges with one between them. |
| `tunnel-bend` | 0, 1 | Joins two neighbouring edges. |
| `tunnel-fork` | 0, 2, 4 | Three exits, evenly spread, around a small chamber. |
| `tunnel-tee-left` | 0, 1, 3 | A straight corridor with an exit next to edge 0. |
| `tunnel-tee-right` | 0, 2, 3 | A straight corridor with an exit next to edge 3. |
| `tunnel-trident` | 0, 1, 2 | Three neighbouring exits. |
| `tunnel-cross` | 0, 1, 3, 4 | Two corridors that cross. |
| `tunnel-hub` | 0, 1, 2, 3, 4, 5 | A chamber with an exit on every edge. |
| `tunnel-mine` | 0, 3 | Rails and a cart full of ore. |
| `tunnel-web` | 0, 2 | A giant spider waits behind its webs. |
| `hall-end` | 0 | The corridor ends in a small chamber. |
| `hall-straight` | 0, 3 | Joins two opposite edges. |
| `hall-curve` | 0, 2 | Joins two edges with one between them. |
| `hall-bend` | 0, 1 | Joins two neighbouring edges. |
| `hall-fork` | 0, 2, 4 | Three exits, evenly spread, around a small chamber. |
| `hall-tee-left` | 0, 1, 3 | A straight corridor with an exit next to edge 0. |
| `hall-tee-right` | 0, 2, 3 | A straight corridor with an exit next to edge 3. |
| `hall-trident` | 0, 1, 2 | Three neighbouring exits. |
| `hall-cross` | 0, 1, 3, 4 | Two corridors that cross. |
| `hall-hub` | 0, 1, 2, 3, 4, 5 | A chamber with an exit on every edge. |
| `hall-door` | 0, 3 | An iron-bound door across the corridor. |
| `hall-stairs` | 0 | The corridor ends in stairs that go down. |
| `hall-trap` | 0, 3 | Pressure plates and spikes across the corridor. |
<!-- corridors:end -->

### Landmarks

![Landmarks](tiles/landmarks.jpg)

<!-- landmarks:start -->
| Tile | Name | Terrain | Paths | Movement | Tags | What it is |
| --- | --- | --- | --- | --- | --- | --- |
| `village` | Village | grass | 0, 3 | 1 | settlement | Cottages with lit windows around a crossing of paths (edges 0 and 3). |
| `castle` | Castle | grass | 0 | 1, blocks sight | settlement, fort | A keep with four towers and banners. Its gate opens to edge 0. |
| `farm` | Farm | grass | - | 1 | settlement | Ploughed fields, a barn and hay bales. |
| `windmill` | Windmill | grass | 0 | 1 | settlement | A windmill in a wheat field; the path ends at its door (edge 0). |
| `camp` | Adventurers camp | grass | - | 1 | rest, fire | Tents around a lit campfire. |
| `standing-stones` | Standing stones | grass | - | 1 | magic | A stone circle with a glowing rune. |
| `graveyard` | Graveyard | grass | - | 1 | undead | Crooked gravestones, a crypt and dead trees. |
| `watchtower` | Watchtower | grass | - | 1 | fort, fire | A stone tower with a signal fire on top. |
| `hill` | Rocky hill | grass | - | 2, blocks sight | height | A steep hill with exposed rock. High ground. |
| `meadow` | Flower meadow | grass | - | 1 | flowers | A clearing full of flowers. |
| `great-tree` | Great tree | forest | - | 2, blocks sight | magic, nature | One enormous ancient tree. |
| `glade` | Hidden glade | forest | - | 2, blocks sight | magic, rest | A clearing with a pond and a ring of mushrooms. |
| `cabin` | Hunter's cabin | forest | - | 2, blocks sight | settlement, rest | A log cabin with a wood pile. |
| `palms` | Palm grove | sand | - | 1 | nature | Palm trees over a small oasis. |
| `treasure` | Buried treasure | sand | - | 1 | loot | A half buried chest full of gold. |
| `shipwreck` | Shipwreck | sand | - | 1 | loot, pirates | The broken hull of a galleon. |
| `reef` | Reef | water | - | no | danger | Sharp rocks breaking the waves. |
| `galleon` | Galleon | water | - | no | pirates, ship | A ship under full sail. |
| `kraken` | Kraken | water | - | no | danger, boss | Tentacles coming out of the sea. |
| `altar` | Altar | temple | - | 1 | magic, boss | A stepped altar with a glowing gem. |
| `columns` | Hall of columns | temple | - | 1 | cover | A ring of columns, some of them fallen. |
| `idol` | Stone idol | temple | - | 1 | magic | A colossal head with burning eyes. |
| `braziers` | Ritual circle | temple | - | 1 | magic, fire | A rune circle lit by six braziers. |
| `ziggurat` | Ziggurat | temple | - | 2, blocks sight | height, boss | A stepped pyramid with a shrine on top. |
| `crystals` | Crystal cluster | cave | - | 1 | magic, light | Large glowing crystals. |
| `mushrooms` | Glowing mushrooms | cave | - | 1 | light, nature | Giant luminous mushrooms. |
| `stalagmites` | Stalagmites | cave | - | 2 | cover | A forest of stone spikes. |
| `cave-pool` | Underground pool | cave | - | 1 | rest | A still pool of blue light. |
| `dragon-bones` | Dragon bones | cave | - | 1 | loot, boss | The skeleton of a huge beast. |
| `volcano` | Volcanic vent | lava | - | no | danger, fire | A cone of rock with a burning crater. |
| `dungeon-door` | Dungeon door | dungeon + wall | - | 1, blocks sight | door | An iron-bound door closing a corridor between edges 0 and 3. |
| `dungeon-chest` | Treasure room | dungeon | - | 1 | loot, light | A chest, coins and torches. |
| `dungeon-library` | Library | dungeon | - | 1 | lore | Bookshelves and a reading table. |
| `dungeon-spikes` | Spike trap | dungeon | - | 2 | trap, danger | A pit full of spikes. |
| `dungeon-portal` | Portal | dungeon | - | 1 | magic, travel | A stone ring holding a swirling portal. |
| `dungeon-pillars` | Pillared room | dungeon | - | 1 | cover, light | Four square pillars with torches. |
| `witch-hut` | Witch's hut | swamp | - | 3 | magic, settlement | A crooked hut on stilts with a green cauldron. |
| `dead-trees` | Dead trees | swamp | - | 3 | cover | Bare trunks among reeds. |
| `frozen-pines` | Snowy pines | snow | - | 2, blocks sight | nature, cover | Pine trees loaded with snow. |
| `ice-spires` | Ice spires | ice | - | 3 | magic, cover | Blue ice spikes. |
| `mountain` | Snowy peak | snow | - | no, blocks sight | height | A mountain that cannot be crossed. |
| `city` | Walled city | grass | 0, 3 | 1, blocks sight | settlement, fort, overview | Seen from far above: walls, towers and dozens of roofs. Its gates open to edges 0 and 3. |
| `town` | Crowded town | grass | - | 2, blocks sight | settlement | Houses on every corner around a well: fills the inside of your own city walls. |
| `market` | Market square | grass | - | 1 | settlement, trade | Stalls with striped awnings around a fountain. |
| `cathedral` | Cathedral | grass | - | 1, blocks sight | settlement, holy | A great church with two spires. |
| `arena` | Arena | grass | 0, 3 | 1 | boss | A ring of stone stands around the sand. Its gates open to edges 0 and 3. |
| `lake` | Lake | grass | - | 3 | rest, nature | A lake with reeds and a rowing boat. |
| `pyramid` | Pyramid | sand | - | 2, blocks sight | height, boss | A golden-tipped pyramid with a dark door. |
| `lighthouse` | Lighthouse | sand | - | 1, blocks sight | light, pirates | A striped tower with a lamp that burns all night. |
| `pier` | Harbour | water + sand | - | 1 | pirates, ship, settlement | A pier with a moored ship. The sea is on edge 0. |
| `mine` | Mine entrance | peaks + grass | - | 4 | travel, loot | Rails come out of the mountain on edges 0 to 1; the way in faces edge 4. |
| `dragon-lair` | Dragon lair | peaks | - | 4, blocks sight | boss, danger, loot, height | A red dragon asleep on its gold, high on a summit. |
| `ice-palace` | Ice palace | snow | - | 2, blocks sight | fort, boss, magic | Six frozen towers around a blue keep. |
| `sunken-ruins` | Sunken ruins | swamp | - | 2 | magic, cover | A drowned courtyard with a rune that still glows. |
| `abyss-bridge` | Bridge over the abyss | temple + abyss | - | 1 | bridge, light | A stone bridge with blue torches between edges 0 and 3. |
| `floating-shrine` | Floating shrine | abyss | - | no | magic, height | An island with a small temple, hanging over the void. |
| `lava-bridge` | Bridge over lava | cave + lava | - | 1 | bridge, fire | A stone bridge with torches between edges 0 and 3. |
| `spider-nest` | Spider nest | cave | - | 2 | danger, boss | Cocoons, a web and its owner. |
| `goblin-camp` | Goblin camp | cave | - | 1 | danger, fire, settlement | Hide tents and skulls on poles around a fire. |
| `throne-room` | Throne room | dungeon | - | 1 | boss, cover | A carpet between columns leads to the throne. |
| `prison` | Prison | dungeon | - | 1 | cover, undead | Two rows of cells. |
| `summoning` | Summoning circle | dungeon | - | 1 | magic, fire, boss | A burning pentagram around a horned skull. |
<!-- landmarks:end -->

### Objects

They stand on any hex, appear and vanish by magic, and can be tied to turns.

![Objects](tiles/objects.jpg)

<!-- objects:start -->
| Object | Name | Tags |
| --- | --- | --- |
| `chest` | Chest | loot |
| `gold` | Pile of gold | loot |
| `barrels` | Barrels and crates | cover |
| `campfire` | Campfire | fire, light |
| `brazier` | Brazier | fire, light |
| `tent` | Tent | rest |
| `oak` | Oak | nature |
| `pine` | Pine | nature |
| `palm` | Palm tree | nature |
| `boulder` | Boulder | cover |
| `crystal` | Crystal | magic, light |
| `obelisk` | Obelisk | magic |
| `statue` | Statue | temple |
| `portal` | Portal | magic, travel |
| `well` | Well | settlement |
| `cauldron` | Cauldron | magic |
| `skulls` | Skull pile | undead |
| `throne` | Throne | boss |
| `signpost` | Signpost | travel |
| `dragon-egg` | Dragon egg | boss |
| `banner` | War banner | fort |
| `rowboat` | Rowing boat | pirates, ship |
<!-- objects:end -->

## The living board

The stage belongs to the map and also works on image maps (`set_board_stage` with `alive: true`). Effects are played once on every screen.

<!-- stage:start -->
**Light**

- `day`: Warm sun from the upper left.
- `dawn`: Low pink light and long shadows.
- `dusk`: Low orange light and long shadows.
- `night`: Moonlight; fires, windows and crystals light the board.
- `cavern`: Almost dark; only glowing things light the board.
- `infernal`: Red light from below.

**Weather**

- `none`: No weather.
- `rain`: Rain and rings on the water.
- `storm`: Heavy rain with lightning.
- `snow`: Slow snow.
- `fog`: Banks of fog drifting over the board.
- `embers`: Sparks rising from the ground.
- `fireflies`: Small lights that wander and blink.
- `leaves`: Leaves carried by the wind.
- `sandstorm`: Streaks of sand crossing the board.

**Entrance style**

- `drop`: Tiles drop onto the table, bounce and shake the board.
- `rise`: Tiles climb out of a dark pit.
- `flip`: Tiles turn over one after another.
- `assemble`: Tiles glide in from outside and lock together.
- `spiral`: Tiles spin down in a spiral.
- `materialize`: Tiles burn into existence with a glowing edge.
- `none`: The board is simply there.

**Entrance order**

- `center`: Rings growing outwards.
- `edges`: Rings closing in.
- `sweep`: A wave from one side to the other.
- `random`: No order.
- `snake`: One tile after another, like writing.

**Effects**

- `entrance`: The board is built again.
- `exit`: Tiles fly off. Replay the entrance to bring them back.
- `quake`: The whole board shakes and tiles jump.
- `shockwave`: A ring lifts the tiles as it passes.
- `ripple`: The board moves like water for a moment.
- `lightning`: A bolt strikes the hex and lights up the board.
- `meteor`: A fireball lands on the hex.
- `burst`: Sparks and a ring of light.
- `birds`: Birds cross the board with their shadows.
- `pit`: The hexes sink into the table and come back.
- `pillar`: The hexes rise towards the viewer and come back.
- `flip`: The hexes turn over in the air.
- `ghost`: The hexes fade until the table shows through, then return.
- `dissolve`: The hexes burn away and are made again.
- `firecolumn`: A pillar of fire rises from the hex up to the ceiling.
- `blaze`: Fire spreads from the hex, burns and dies out. For fire that stays, use a zone.
- `meteors`: Fireballs rain around the hex and leave it burning.
- `dragon`: A dragon flies over the hex and burns everything on its way.
- `fissure`: The ground cracks open and lava shows below.
- `supernova`: A star gathers light over the hex and blows up.
- `blackhole`: It bends the light, swallows the tiles around it and gives them back.
- `tornado`: A whirlwind wanders around the hex and lifts the tiles.
- `waterfall`: Water falls from the ceiling on the hex, spreads and runs over the border.
- `flood`: Water covers the whole board and spills over its borders.
- `tsunami`: A huge wave crosses the board from side to side.
- `freeze`: Ice bursts from the hex, freezes the ground and melts.
- `toxic`: Green fumes spread from the hex.
- `summon`: Rune circles are drawn over the hex and the tiles float.
- `ray`: A golden beam comes down on the hex.
- `dome`: A dome of force covers the hexes.
- `chain`: A bolt jumps from hex to hex.
- `starfall`: Blue stars rain and burst into sparkles.

**Zones**

- `fire`: Flames over burnt ground.
- `water`: Water over the ground; it spills over the border of the board.
- `ice`: Ice and frost.
- `poison`: Green fumes and bubbles.

**Built-in overlays**

- `fire`: Flames seen from above.
- `blue-fire`: Cold magical flames.
- `magic-circle`: Two rune rings turning against each other.
- `portal`: A swirling vortex.
- `smoke`: Grey smoke drifting up.
- `poison`: Green bubbling gas.
- `lightning`: Arcs jumping inside the hex.
- `sparkles`: Golden glitter, good for treasure.
- `heal`: Rising green lights.
- `shield`: A hexagonal force field.
- `ripples`: Rings on water.
- `fog`: Slow fog for regions or the whole board.
- `target`: A pulsing marker for the hex in play.
- `frost`: Ice crystals growing and melting.
- `shadow`: Violet tendrils.
- `butterflies`: Butterflies over a meadow.
<!-- stage:end -->

Overlays accept any GIF, APNG or WebP, by address or as a data URL. For GIFs on a black background use the `screen` blend: black becomes transparent.

**On a projector.** Open `/?screen=board` in the browser that feeds the projector and press F. Black is not projected, so the board seems to stand on the table; tiles that fall from the ceiling grow, blur their shadow and shake the rest when they land. If the surface has its own hexes, match them with the wheel, drag and R.

## Add a piece

1. Declare it in `services/tiles/catalog.ts` (`landmark(...)` or `O(...)`) and add its name to `i18n/es.ts`.
2. Model it in `tools/tileforge/scenes.py` with the function named like its `scene`.
3. Render it. Any computer with Python 3.11 and `pip install bpy openexr pillow numpy` will do; no graphics card is needed:
   ```bash
   npx tsx tools/tileforge/export-specs.ts specs.json
   python tools/tileforge/forge.py specs.json public/tiles --only "tile/my-tile$"
   ```
4. Run `npx tsx tools/docs/make-tiles-doc.ts` and `node --import tsx --test scripts/tiles.test.ts`.

Each piece is two files. `<id>.jpg` is the colour without sun. `<id>.data.jpg` holds six grey cells: normal x, normal y, height, fluid (opacity on objects), sway and glow. The picture goes beyond the hex, and the engine cuts it, so there are no white rims.

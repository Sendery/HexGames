<div align="center">

<img src="docs/banner.webp" alt="Hex Map Creator" width="100%">

<h1 align="center"><sub>⬢</sub> Hex Map Creator</h1>

**Turn any image into a living hex map for your tabletop campaign: plan it turn by turn, write the story, run the table, and let AI agents help.**

![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-81%20tools-8b5cf6)
![Languages](https://img.shields.io/badge/i18n-EN%20%C2%B7%20ES-0ea5e9)
![Roles](https://img.shields.io/badge/roles-Game%20Master%20%C2%B7%20Players-10b981)

![Tour of Hex Map Creator](docs/screenshots/tour.gif)

</div>

## ✨ At a glance

![Chapters, Story flow, Rules, Character sheet, Preview as player and Spanish interface](docs/screenshots/collage.webp)

| | |
| --- | --- |
| 🗺️ **Map** | Events on hexes, regions, layers, measure, turn-by-turn playback |
| 🧩 **Tile boards** | 353 pieces that fit together (caves with tunnels, dungeons, walled towns, mountains), 9 themes, living water, wind, lava and weather, and 32 effects made for a projector |
| 🕰️ **Timeline** | Schedule matrix, **Story flow** swimlanes, phases and alerts |
| 📖 **Story** | Dialogue beats with voice and GIFs, the **Cast** with character sheets, and the written story in **Chapters** |
| 📦 **Compendium** | **Items** and the **rule book**, with 125 starter rules on demand |
| 🎲 **At the table** | The **Game Master** runs the turn; **players** join with a room code and see only what is revealed |
| 🤖 **AI agents** | Every feature is an **MCP tool** too: agents and people work on the same live workspace |
| 🌍 **Languages** | English and Spanish, ready for more |

## PyRats: La Isla del Tesoro Rateril

HexGames runs the table; PyRats is the Godot companion. The island overview links to four encounter boards, each with its own hex grid. The observer displays only revealed terrain and effects, while the mobile app keeps the adventure and rules together.

| Observer preview | Simulated playtest |
| :---: | :---: |
| [![Fog of war around the landing and animated hex effects](docs/screenshots/pyrats/projection.jpg)](docs/screenshots/pyrats/projection-demo.mp4) | [![Captain Whiskers at the Well of Bottles during a simulated turn](docs/screenshots/pyrats/whiskers.jpg)](docs/screenshots/pyrats/whiskers-demo.mp4) |
| [Watch the illustrated projection preview (MP4)](docs/screenshots/pyrats/projection-demo.mp4) | [Watch Captain Whiskers' annotated replay (MP4)](docs/screenshots/pyrats/whiskers-demo.mp4) |

<table>
<tr>
<td width="50%" align="center"><img src="docs/screenshots/pyrats/river-loop.gif" width="360" alt="Animated river and bridge encounter"><br><sub>Ambient loop: the river under the bridge.</sub></td>
<td width="50%" align="center"><img src="docs/screenshots/pyrats/overview-mobile.jpg" width="260" alt="PyRats mobile adventure screen showing the island and its four encounters"><br><sub>PyRats on Android emulator: overview and encounter selector.</sub></td>
</tr>
</table>

The projection clip is a software preview, not a recording of the physical projector. The replay is reconstructed from a simulated game, not a recording of a live session. See the [encounter guide](docs/pyrats-encuentros.md) or the [companion app and full QA downloads](https://github.com/Sendery/PyRats/releases/tag/v1.3.0-qa) (private GitHub repository).

## 🚀 Getting started

```bash
npm install
npm run dev          # http://localhost:3000  (web app + MCP endpoint)
```

Requirements: Node.js 20 or newer. AI features (AI map, dialogue script, GIFs, voice) need `GEMINI_API_KEY` in the server environment. Everything else works without a key.

| Script | What it does |
| --- | --- |
| `npm run dev` | Web app, API and MCP endpoint on port 3000 |
| `npm run mcp` | MCP server over stdio (bridges to `npm run dev` if it is running) |
| `npm run lint` | Type check (`tsc --noEmit`) |
| `npm run build` | Production build of the web app |
| `npm run i18n:check` | Lists the interface texts a language is missing |

---

## 🕯️ The Game Master's table

Leather for tools, parchment for what is written, linen for time and wax seals for event categories. The **index** on the left lists every section at once, and **Game table** gathers what you need while playing: room and players, projector effects and PyRats. The design rules and credits are in [docs/ui-rpg.md](docs/ui-rpg.md). Some screenshots further down still show the previous look.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/rpg-01-map.webp" alt="Map"><br><sub><b>Map</b>: seals place an event on the selected hex</sub></td>
<td width="50%"><img src="docs/screenshots/rpg-02-event.webp" alt="Event dialog"><br><sub><b>Event</b>: category seals and turn tokens</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/rpg-03-schedule.webp" alt="Schedule"><br><sub><b>Schedule</b> on linen</sub></td>
<td><img src="docs/screenshots/rpg-04-cast.webp" alt="Cast"><br><sub><b>Cast</b>: character cards with stats and inventory</sub></td>
</tr>
</table>

## 🗺️ Map

Pick an image (procedural, AI or upload), tune the hex grid, and start placing **events**. Click a hex to open the **Selected hex** panel, paint **regions**, filter events and switch **layers**. The bar at the bottom is the timeline: **All turns / By turn**, play and pause.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/after-01-setup.webp" alt="Setup"><br><sub><b>Setup</b>: procedural, AI or uploaded image with a live grid preview</sub></td>
<td width="50%"><img src="docs/screenshots/after-03-selected-hex.webp" alt="Selected hex"><br><sub><b>Selected hex</b>: its events, region and quick actions</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/after-05-layers-menu.webp" alt="Layers"><br><sub><b>Layers</b>: grid, coordinates, regions, links, story path</sub></td>
<td><img src="docs/screenshots/after-09-delete-toast-undo.webp" alt="Undo"><br><sub>Every deletion can be <b>undone</b>; the history is shared with agents</sub></td>
</tr>
</table>

## 🧩 Tile boards

**Setup › Tile board** builds a board from 353 documented pieces that always fit: classic RPG, deep forest, pirate islands, lost temple, caverns, dungeon, swamp, frozen north and inferno. Choose a theme and a seed, draw the board with one letter per hex, or paint terrain on the map and let the tiles around it adapt. Image maps keep working as before.

<table>
<tr>
<td width="50%"><img src="docs/tiles/board-overworld.webp" alt="Classic RPG board"><br><sub><b>Classic RPG</b>: coast, forests, mountains, snow, a walled town and roads</sub></td>
<td width="50%"><img src="docs/tiles/board-caverns.webp" alt="Caverns board"><br><sub><b>Caverns</b>: tunnels join the caves; lava, crystals and mushrooms light the walls</sub></td>
</tr>
<tr>
<td><img src="docs/tiles/entrance.webp" alt="Tiles falling from the ceiling"><br><sub><b>Entrances</b>: tiles fall from the ceiling and the whole board trembles</sub></td>
<td><img src="docs/tiles/panel.webp" alt="Board panel"><br><sub><b>Map › Board</b>: effects, light, weather, tiles, objects and GIF overlays</sub></td>
</tr>
</table>

- **Alive**: grass and trees sway, water and lava flow, clouds pass, fires flicker; day, dawn, dusk, night, cavern and infernal light; rain, storm, snow, fog, embers, fireflies, leaves and sandstorm.
- **Entrances**: fall from the ceiling, rise, domino flip, fly in, whirlwind and magic, in five orders.
- **Effects** on any hex: earthquake, shock wave, ripple, lightning, meteor, magic burst, birds, pit, pillar, flip, ghost (transparency), dissolve, fire column, blaze, meteor shower, dragon, fissure, supernova, black hole that swallows tiles, tornado, waterfall, flood, tsunami, ice nova, poison cloud, summoning circle, ray of light, magic dome, chain lightning and falling stars.
- **Zones** that stay: hexes on fire, flooded (the water spills over the border of the board), frozen or poisoned.
- **Structures**: drag over the map to dig cave tunnels and dungeon corridors, or to raise city walls whose gates open where a path crosses.
- **Objects** that appear by magic, also on a given turn, and **animated GIF overlays** on a hex, a region or the whole board: 16 built in, or yours.
- **Projector screen** (`/?screen=board`): only the board, on black, with zoom, turn and mirror to match the table.

How the pieces join, the full catalogue and how to add new ones: [docs/tiles.md](docs/tiles.md).

## 🕰️ Timeline and Story flow

**Schedule** shows events per turn; **Story flow** shows how the story threads run, **merge** and **split** on decisions. Each thread is a lane, each column a turn, each arrow a follow-up with the choice that leads to it.

![Story flow](docs/screenshots/rpg-05-story-flow.webp)

Click an empty place in a band to add an event in that thread and turn.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/fork-09-create-follow-up.webp" alt="Create and link follow-up"><br><sub><b>Create and link follow-up</b>: the next event, same hex and thread, already linked</sub></td>
<td width="50%"><img src="docs/screenshots/fork-10-alert-follow-up-order.webp" alt="Alerts"><br><sub><b>Alerts</b>: overloads, stacked hexes, and follow-ups scheduled before their cause</sub></td>
</tr>
</table>

<details>
<summary><b>Copy as Mermaid</b>: the same diagram as text (click to see the example campaign)</summary>

```mermaid
flowchart LR
  subgraph lane0["Prophecy"]
    e1["Old Shrine<br/><small>Turn 1</small>"]
    e10["Eclipse Rite<br/><small>Turn 8</small>"]
  end
  subgraph lane1["Smugglers"]
    e3["Supply Convoy<br/><small>Turn 1</small>"]
    e6["Smugglers' Deal<br/><small>Turn 3</small>"]
    e9["Night Escape over the Bridge<br/><small>Turn 6</small>"]
  end
  subgraph lane2["The siege"]
    e4["Goblin Ambush<br/><small>Turn 2</small>"]
    e5["Beacon Lit<br/><small>Turn 3</small>"]
    e7{{"Council of War<br/><small>Turn 5</small>"}}
    e8["Last Stand at the Gate<br/><small>Turn 6</small>"]
  end
  e4 --> e5
  e5 --> e7
  e3 --> e6
  e6 -- "The key is on the table" --> e7
  e1 -- "The priest speaks" --> e7
  e7 -- "Hold the walls" --> e8
  e7 -- "Flee by night" --> e9
  e8 --> e10
  e9 --> e10
  style e7 stroke-width:3px
  style e10 stroke-width:3px
```

Agents get it from `get_story_flow` (`format: "mermaid"`) or `export_map` (`story_flow_mermaid`).
</details>

## 📖 Story: beats, cast and chapters

Play the dialogue beats in order, edit lines with voice and GIFs, give every cast member a **character sheet** and an **inventory**, and write the story itself in **Chapters**.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/fork-05-chapters-read.webp" alt="Chapters"><br><sub><b>Chapters</b>: numbered chapters and scenes; links become buttons</sub></td>
<td width="50%"><img src="docs/screenshots/fork-06-chapters-write-link.webp" alt="Insert link"><br><sub><b>Insert link</b> to any event, cast member, item, rule, region or chapter</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/fork-08-character-sheet.webp" alt="Character sheet"><br><sub><b>Character sheet</b>: level, health, strength, dexterity, cunning, base die; inventory with value</sub></td>
<td><img src="docs/screenshots/after-07-story-workspace.webp" alt="Story play"><br><sub><b>Play</b>: the story beats in order, with GIFs and audio</sub></td>
</tr>
</table>

The character sheet is the same as in the PyRats app: eight slots for worn items, life and courage, combat, skills, training, states, coins and experience. **Load the PyRats crew** adds its three characters and 48 items, and PyRats can bring or send characters with the temporary play code ([format](docs/crew-format.md)).

Chapter text is plain text with links written as `@[name](kind:id)`, never HTML. Links to deleted things show up as **broken links**.

## 📦 Compendium

**Items** (equipment, consumables, artefacts) with image, price, minimum level, tags and the rules that apply. **Rules** with categories, examples and images, split into **active** and **inactive**. **Load starter rules** adds 125 generic rules in 12 categories without touching yours.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/fork-01-compendium-items.webp" alt="Items"><br><sub><b>Items</b>: tags, prices and who carries each one</sub></td>
<td width="50%"><img src="docs/screenshots/fork-03-compendium-rules.webp" alt="Rules"><br><sub><b>Rules</b>: the rule book, active and inactive</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/fork-02-item-editor.webp" alt="Item editor"><br><sub>Item editor: tags, rules, carried by, mentioned in</sub></td>
<td><img src="docs/screenshots/fork-04-rule-editor.webp" alt="Rule editor"><br><sub>Rule editor: categories, examples, reference images</sub></td>
</tr>
</table>

## 🎲 Game Master and players

```mermaid
flowchart LR
  GM["🧙 Game Master<br/><small>browser on the server<br/>or Game Master key</small>"]
  AG["🤖 AI agent<br/><small>MCP: /mcp or stdio</small>"]
  S[("⬢ Hex Map Creator server<br/><small>live workspace · shared undo<br/>turn playback</small>")]
  F{{"🛡️ Player filter<br/><small>services/playerView.ts</small>"}}
  P1["🎲 Player<br/><small>room code</small>"]
  P2["🎲 Player's agent<br/><small>/mcp/player</small>"]
  GM <--> S
  AG <--> S
  S --> F
  F --> P1
  F --> P2
```

The Game Master builds the map and **sets the turn for everyone**. Players join with the **room code** and get a read-only map on the Game Master's turn: no events or regions **Hidden from players**, no dialogues, cast, items or chapters, and only the **active** rules. The server filters what it sends, so hidden things never reach a player's device.

<table>
<tr>
<th width="50%">Game Master, turn 3</th>
<th width="50%">Player, same turn</th>
</tr>
<tr>
<td><img src="docs/screenshots/roles-01-gm-map-turn3.webp" alt="Game Master"></td>
<td><img src="docs/screenshots/roles-03-player-map-turn3.webp" alt="Player"></td>
</tr>
<tr>
<td><img src="docs/screenshots/roles-05-gm-preview-as-player.webp" alt="Preview as player"><br><sub><b>Preview as player</b>: see exactly what the table sees</sub></td>
<td><img src="docs/screenshots/roles-04-player-map-turn5.webp" alt="Player on turn 5"><br><sub>The GM moves to turn 5: the <i>Council of War</i> appears for everyone</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/roles-06-gm-room-dialog.webp" alt="Game session"><br><sub><b>Game session</b>: room code, invite link, players, New room code</sub></td>
<td><img src="docs/screenshots/fork-12-player-rules.webp" alt="Rules in play"><br><sub><b>Rules in play</b>: players read the active rules</sub></td>
</tr>
</table>

<details>
<summary><b>How a session works</b></summary>

1. Start the server (`npm run dev`). The console prints the **room code** and the **Game Master key**. Open the app on that computer: you are the Game Master.
2. Click the room code to open **Game session**: copy the code or an invite link (`http://<server>:3000/?room=CODE`), see who is connected, remove a player, create a **New room code** (everybody must join again) or **Preview as player**.
3. Players open the link, enter the room code and their name. While no map is open they see a waiting screen.
4. Mark story-critical events and regions as **Hidden from players**. Playback runs on the server, so every screen moves through turns together.
5. To be Game Master from another device, enter the Game Master key there (also shown in **Game session**). Set `HEXMAP_GM_KEY` to choose a fixed key.

| Join screen | Waiting for the Game Master | New room code |
| --- | --- | --- |
| ![Join](docs/screenshots/roles-02-join-screen.webp) | ![Waiting](docs/screenshots/roles-12-player-waiting.webp) | ![Kicked](docs/screenshots/roles-13-player-kicked.webp) |

Players' agents use a read-only endpoint, `POST /mcp/player?token=<token>` (token from `POST /api/table/join`), with `get_table_state`, `list_visible_events`, `inspect_hex` and `list_rules`. The full `/mcp` endpoint is for the Game Master only; from another device it needs the key in `X-GM-Key` or as a Bearer token.
</details>

## 🤖 AI agents (MCP)

**Everything a person can do in the browser, an agent can do through MCP**, and both see each other's changes live. While an agent works, the header shows **Agent active**. The rule and the full capability ↔ tool matrix are in [AGENTS.md](AGENTS.md).

<table>
<tr>
<td width="50%"><img src="docs/screenshots/after-13-agent-driven.webp" alt="Agent driving the app"><br><sub>An agent moves the camera and creates an event; the browser follows live</sub></td>
<td width="50%"><img src="docs/screenshots/after-10-event-form-from-mcp.webp" alt="Dialog opened by an agent"><br><sub>Agents open dialogs, switch workspaces and select hexes</sub></td>
</tr>
</table>

```json
{
  "mcpServers": {
    "hex-map-creator": { "command": "npm", "args": ["run", "mcp"], "cwd": "/path/to/HexGames" }
  }
}
```

Or Streamable HTTP at `POST http://localhost:3000/mcp`.

| Area | Tools |
| --- | --- |
| Navigation and UI | `navigate`, `select_hex`, `set_active_tool`, `set_layer_visibility`, `set_event_filters`, `set_timeline_filters`, `set_compendium_filters`, `control_viewport`, `open_event_editor`, `set_language` |
| Map and events | `create_map`, `create_procedural_map`, `generate_ai_map`, `import_map_json`, `create_event` (`followUpOf`), `update_event`, `link_events`, `create_region`… |
| Tile boards | `list_board_catalogue`, `create_tile_board`, `get_tile_board`, `paint_board_terrain`, `draw_board_line`, `list_fitting_tiles`, `place_tile`, `set_board_stage`, `save_board_object`, `save_board_overlay`, `save_board_zone`, `play_board_effect`… |
| Timeline | `set_active_turn`, `control_playback`, `get_story_flow`, `get_coordination_alerts`, `create_milestone`… |
| Story | `set_event_dialogue`, `add_dialogue_line`, `generate_ai_dialogue`, `create_character`, `change_inventory`, `list_chapters`, `create_chapter`, `move_chapter`, `set_story_summary`… |
| Compendium | `list_items`, `create_item`, `manage_item_tags`, `list_rules`, `create_rule`, `manage_rule_categories`, `load_starter_rules`… |
| Table | `get_session`, `rotate_room_code`, `remove_player`, `get_player_view` |
| History and output | `undo`, `redo`, `get_workspace_state`, `export_map` (JSON, PNG, Markdown, CSV, dialogues, story, Compendium, Mermaid), `hexmap://workspace/*` resources |

## 🌍 Languages

English and Spanish. The Game Master's language applies to every Game Master screen (and agents can set it with `set_language`); each player chooses their own; **Auto** follows the browser.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/fork-14-chapters-es.webp" alt="Capítulos"></td>
<td width="50%"><img src="docs/screenshots/roles-08-story-flow-es.webp" alt="Flujo de historia"></td>
</tr>
</table>

To add a language: copy `i18n/es.ts` to `i18n/<code>.ts`, translate the values (keep the `{placeholders}`), register it in `LOCALES` in `i18n/index.ts`, and run `npm run i18n:check` until nothing is missing.

---

<details>
<summary><b>⌨️ Keyboard shortcuts</b></summary>

| Keys | Action |
| --- | --- |
| `1` `2` `3` | Select · Pan · Measure tool |
| Space + drag, middle mouse, Shift + drag | Pan |
| Wheel, `+` `−` `0` | Zoom, fit map |
| Arrow keys / Enter (canvas focused) | Move the selected hex / open its events |
| `[` `]`, `P`, `A` | Previous/next turn, play/pause, all turns |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| `?` | Shortcuts help |
</details>

<details>
<summary><b>🕰️ Before and after the usability pass</b></summary>

Before, the tools lived in stacked modals:

| Setup | Editor | Coordinator modal | Modal over a modal |
| --- | --- | --- | --- |
| ![Setup before](docs/screenshots/before-01-setup.webp) | ![Editor before](docs/screenshots/before-02-editor.webp) | ![Coordinator modal before](docs/screenshots/before-05-coordinator-modal.webp) | ![Modal over modal before](docs/screenshots/before-07-modal-over-modal.webp) |

After: workspaces in one header, a **Selected hex** panel, filters, toasts with **Undo**, keyboard shortcuts:

| | |
| --- | --- |
| ![Map](docs/screenshots/after-02-editor.webp) | ![Filters](docs/screenshots/after-04-filters.webp) |
| ![Timeline](docs/screenshots/after-06-timeline-workspace.webp) | ![Cast](docs/screenshots/after-08-story-cast.webp) |
| ![New map confirmation](docs/screenshots/after-11-new-map-confirm.webp) | ![Keyboard shortcuts](docs/screenshots/after-12-shortcuts.webp) |
| ![Narrow screen](docs/screenshots/after-14-narrow-screen.webp) | ![PNG exported by an agent](docs/screenshots/after-15-mcp-png-export.webp) |
</details>

<details>
<summary><b>🧩 Project structure</b></summary>

```
Root.tsx                     Who is using this browser: Game Master, player, or join screen
App.tsx                      Game Master app: campaign index, live sync (SSE), toasts, undo/redo, autosave
i18n/                        t(), language list, dictionaries (es.ts)
data/starterRules.ts         Starter rule book (loaded on demand)
components/
  CampaignIndex.tsx          Navigation: every workspace and section
  TableView.tsx              Game table: room, players, projector, PyRats
  rpg.tsx                    Glyphs, wax seals, portraits, wool colours
  PlayerApp.tsx              Player app: read-only map that follows the Game Master's turn
  session.tsx                Join screen, room button, Game session dialog, language menu
  ImageSetup.tsx             Setup: procedural / AI / upload, grid preview
  MapEditor.tsx              Map workspace + hosts Timeline and Story workspaces
  CoordinatorConsole.tsx     Timeline workspace
  StoryFlow.tsx              Timeline › Story flow (swimlane diagram)
  DialogueStudioModal.tsx    Story workspace (Play / Edit / Cast / Chapters)
  ChaptersPanel.tsx          Story › Chapters (tree, editor, links)
  CharacterManager.tsx       Cast list and form (character sheet, inventory, gallery)
  CompendiumView.tsx         Compendium workspace (Items, Rules)
  EventFormModal.tsx         Event dialog (list / add / edit, create and link follow-up)
  ExportView.tsx             Export workspace
  ImageField.tsx             Image / gallery fields (URL or upload)
  ui.tsx                     Modal, confirm dialog, toasts, tabs, shortcuts help
services/
  hexCore.ts                 Isomorphic domain logic (hex math, turns, alerts, exports)
  proceduralCore.ts          Isomorphic procedural terrain
  uiState.ts                 Shared UI state merge rule
  storyFlow.ts               Story flow model + Mermaid export
  storyChapters.ts           Chapter tree, links (@[name](kind:id)), story Markdown
  compendium.ts              Items, tags, rules, categories, inventories, Compendium Markdown
  playerView.ts              What players may see
  sessionClient.ts           Game Master key / player seat in the browser
  mapService.ts              Canvas rendering and downloads (browser)
server/
  workspaceStore.ts          Live workspace, SSE broadcast, shared undo/redo history, turn playback
  sessionStore.ts            Room code, players, Game Master key
  uiStateSchema.ts           zod schemas for the shared UI state
  imageRendering.ts          Server-side procedural maps and PNG export (resvg)
  ai*Generator.ts            Gemini integrations
mcp/
  createMcpServer.ts         MCP tools, resources and prompts (Game Master)
  compendiumTools.ts         Compendium, inventory and chapter tools
  createPlayerMcpServer.ts   Read-only player tools (/mcp/player)
  stdio.ts                   Stdio transport + bridge to the HTTP workspace
scripts/i18n-check.mjs       Missing-translation check
server.ts                    Express server: web app, /api/workspace, /api/session, /api/table, /mcp, /mcp/player
```
</details>

📱 Porting to a phone app? See the [Expo Go integration guide](docs/expo-go-integration.md).

## License

This project is licensed under the MIT License. Icons from [Game Icons](https://game-icons.net) (Lorc, Delapouite and contributors) are CC BY 3.0; see [docs/ui-rpg.md](docs/ui-rpg.md#credits).

## Exportar una aventura a PyRats por QR

En la vista del máster, abre **Exportar → Pasar aventura a PyRats**.
Si HexGames está en localhost, escribe la dirección del ordenador
visible desde el teléfono, por ejemplo `http://192.168.1.25:3000`.
Mantén ambos dispositivos en la misma red de confianza (HTTPS si no es
local). **Generar QR para PyRats** comparte una instantánea del proyecto
actual, no una sincronización con el editor.

Escanéalo con la cámara del teléfono y copia la dirección. En PyRats,
entra en **Historia**, abre o elige la partida de la aventura, selecciona
**Modo máster** y pega el enlace. También puedes descargar el JSON desde
la página del QR e importarlo como archivo. Para conservar el fondo
sin conexión, el mapa debe tenerlo incrustado; se incluye automáticamente
el fondo de demostración `/map.png`.

La dirección permite leer la copia de máster a cualquiera que tenga el
enlace hasta que caduque (10 minutos, o antes si reinicias el servidor).
No se debe compartir entre jugadores. El QR no contiene el mapa ni la
clave del máster. Desde PyRats se consulta la copia; la edición del mapa
sigue en HexGames.

## Proyección: efectos manuales y automáticos

Con el tablero abierto, ve a **Exportar → Efectos de proyección**. Vincula
el mando y el visor. El código de mando se pega en la revisión de máster
de PyRats; el código de visor se usa en Videomapping. Son distintos, duran
una hora y no dan acceso al editor del máster. Cambiar de tablero, rotar
el código de sala o volver a emparejar invalida los anteriores.

Puedes disparar bandadas y estallidos en un hexágono nativo, activar o
pausar el ambiente, o añadir una regla por turno o por aparición de una
pista visible. Las reglas se aplican al tablero activo y se mantienen en
memoria durante la ejecución del servidor. Reiniciar el servidor las borra.
Los efectos viajan al visor/proyector vinculado; la niebla final se aplica
en Videomapping. El MCP de HexGames ofrece `get_projection_state`,
`send_projection_effect` y `set_projection_rules` para el máster.

En WSL, abre el mapa de la isla en HexGames, busca el código de visor y
ejecuta, desde `~/Workspaces/Jetson/videomapping`:

```bash
./preview_hexgames.sh http://IP_DE_HEXGAMES:3000
```

El visor local combina los eventos del servidor con los clics que simulan
minis. Si conectas otro tablero, pasa su JSON nativo y la carpeta de su
conversión `pmap.fog_hexgames` como segundo y tercer argumentos. La salida
HDMI puede consumir el mismo flujo `pmap.hexgames_observer` con `--project`;
para combinar D455 y servidor, pasa las posiciones de cámara por stdin al
observador usando `--with-stdin`. Esto no cambia las posiciones ni el turno
del juego al ejecutar un efecto visual.

## Ensayo PyRats: Dos caminos, una tripulación

En la vista del máster, abre el mapa de la isla y ve a **Exportar →
Dirigir partida de PyRats**. El código temporal permite que el panel de
máster de Godot dirija esa mesa. El MCP de HexGames ofrece
`get_pyrats_game` y `act_pyrats_game` sobre el mismo estado.

El kit de ensayo recorre dos caminos, encuentro, reunión, puerta, cofre,
búsqueda y botín. El guion ejecutable está en `examples/pyrats/dos-caminos.json`.
Ejecuta `scripts/pyrats-rehearsal.ts` únicamente contra una sala local
aislada con el mapa de la isla abierto, usando la clave de esa sala en
`PYRATS_REHEARSAL_GM_KEY`. No lo uses sobre una partida real.

Las reglas de este piloto, no definitivas, son: un movimiento a un vecino
y una acción por ficha y turno; los ataques son adyacentes, 4+ con d6/d8,
1 PV de daño. Forzar y buscar consumen la acción aunque fallen. Una puerta
cerrada impide entrar, el cofre se abre antes de recoger su contenido y la
búsqueda revela el escondite. Las acciones de máster preparan el tablero
o dejan notas. Las rondas de fichas no adelantan por sí solas la fase
narrativa de HexGames. El estado operativo es de la sala en ejecución,
no un reemplazo del archivo de aventuras ni del editor de HexGames.

# AGENTS.md — Hex Map Creator Engineering & MCP Contract

This document defines mandatory engineering rules for any human developer or AI coding agent working on **Hex Map Creator**.

## 0. Golden Rule: every feature works for people AND for agents (MCP)

> **Every development and every feature of this application MUST be usable both by a person in the browser and by an AI agent through the MCP server.**
> A feature is not finished until an agent can do, through MCP, everything a person can do with it in the UI.
>
> *(ES) Todo desarrollo o funcionalidad de la aplicación tiene que tener soporte en el MCP, de forma que la aplicación pueda ser usada indistintamente por un usuario (navegador) o por un agente (vía MCP).*

This applies to:

- **Data actions**: creating, editing, deleting, linking, reordering, importing, exporting, generating.
- **UI actions**: navigation between workspaces and tabs, selection, tools, layers, filters, camera, playback, opening/closing dialogs, undo/redo.
- **Reads**: anything a person can see (lists, details, counts, alerts, previews) must be readable through a tool or resource.

### Definition of done (checklist for every PR / change)

1. [ ] Domain logic lives in a shared, DOM-free module (`services/hexCore.ts`, `services/proceduralCore.ts`, `services/uiState.ts`, …) usable by the browser **and** the Node server.
2. [ ] If the change adds or changes **UI state** that a person can control (a tab, toggle, filter, selection, mode, dialog), that state lives in the shared `WorkspaceUIState` (`types.ts`), has a default in `DEFAULT_WORKSPACE_UI_STATE` (`constants.ts`) and a zod schema in `server/uiStateSchema.ts`. Do **not** keep controllable UI state only in local React state.
3. [ ] A typed MCP tool (or resource) in `mcp/createMcpServer.ts` exposes the action, with strict `zod` validation and a description written in the same words the UI uses (see glossary).
4. [ ] Mutations go through `workspaceStore` (`server/workspaceStore.ts`) so they are broadcast over SSE to every browser, recorded in the shared undo/redo history, and visible to other agents.
5. [ ] The browser applies changes coming from MCP live (no reload), and changes made in the browser are visible to MCP (`get_workspace_state`).
6. [ ] The capability matrix below (section 3) is updated.
7. [ ] `npm run lint` and `npm run build` pass, and the new tools were exercised over **HTTP** (`POST /mcp`) and **stdio** (`npm run mcp`).
8. [ ] Every visible text is wrapped in `t('…')` (English sentence as the key, `{placeholders}` for values) and has a translation in every language: `npm run i18n:check` reports 0 missing (see section 5).
9. [ ] Roles are respected (see section 6): new Game Master endpoints stay behind `requireGm`, and anything players can see goes through `services/playerView.ts`. Data marked **Hidden from players** must never reach `/api/table/*` or `/mcp/player`.

**Allowed exceptions** (document them in section 3 when you add one):
purely presentational, per-device behaviour (mouse hover, tooltips, toasts, the keyboard-shortcuts help, onboarding hints), and things that physically require the person's device (microphone recording, OS file pickers, browser `localStorage` drafts, file downloads). For device-bound inputs, MCP must still offer an equivalent path (e.g. pass a data URL instead of picking a file).

### HexGames + PyRats: MCP parity for the projector workflow

> Every action available in **HexGames or PyRats** must have a corresponding action, tool, or resource in the **HexGames MCP**. This includes actions used with the projector, such as selecting a board, controlling ambient layers, launching an effect on a hex, or configuring automatic triggers.

- The UI, PyRats connector and HexGames MCP must use the same domain operation, validation, input semantics, and results. A separate observer transport may consume the live projection state, but it does not replace MCP parity.
- Keep microphone capture and explicit consent on the recording device; the MCP must not start recording, accept raw audio, or read transcripts. The Game Master can check local audio availability and delete a known recording session through the same room-scoped service. Never expose audio or transcripts to players or projector observers.
- Keep role boundaries identical. Only Game Master operations can change the shared projection state or configure rules; player and projector observers get the permitted read-only projection view. Never expose private annotations, master credentials or unrevealed rule definitions through an observer or player interface. The rendered projection must still mask undiscovered terrain and effects with fog-of-war.
- For a device-bound gesture (e.g. choosing a file or entering a pairing key), document the equivalent data operation and keep credential delivery explicit. Device-side visibility switches are not permission grants.
- New actions are incomplete until the capability matrix names the MCP counterpart and tests cover parity, input validation, and unauthorized access. Verify that bridged stdio and HTTP affect the same projection; an emitted one-shot visual effect cannot be undone, whereas replacing rules is explicit and reversible by reapplying the prior rules.


For a live PyRats short game, apply the shared game actions in `server/tablePlay.ts`.
Round, initiative, piece health, discoveries, and the play log are runtime state, not editor data.
The editor undo stack does not undo a dice result or a turn; never auto-retry a game mutation after
a lost MCP reply. Read the current game before deciding whether another action is needed.

## 1. Architecture Overview

- **Shared domain core**
  - `services/hexCore.ts`: hex math (`generateHexGrid`, `getHexVertices`, `getHexDistance`, `getHexNeighbors`, `getHexesInRadius`), turn activation (`isAnnotationActiveOnTurn`, `doesAnnotationTriggerOnTurn`), coordination alerts (`getCoordinationAlerts`), dialogue sequencing (`getLinearDialogueEvents`, `syncDialogueFullText`, `isSafeMediaUrl`) and text exports (`generateMarkdownLegend`, `generateCsvSchedule`, `generateDialoguesMarkdown`).
  - `services/proceduralCore.ts`: DOM-free procedural terrain (`synthesizeTerrain`, `buildProceduralOverlaySvg`), used by the Setup screen and by `create_procedural_map`.
  - `services/uiState.ts`: `mergeUiState`, the single merge rule for UI state patches (browser, server and MCP).
  - `services/storyFlow.ts`: `buildStoryFlow` (threads = lanes, turns = columns, links = edges, merges and decisions) and `storyFlowToMermaid`, used by Timeline › Story flow and `get_story_flow`.
  - `services/compendium.ts`: Compendium items, item tags, rules, rule categories, starter rules merge (`mergeStarterRules`), character sheets (`normalizeStats`) and inventories (`changeInventory`, `setInventory`, `findCharactersWithItem`), `generateCompendiumMarkdown`. Every mutation is a pure `MapData → MapData` function used by the browser and the MCP tools.
  - `services/characterSheet.ts` and `services/crew.ts`: the sheet shared with the PyRats app (slots, skills, sums) and the exchange format. **Change them only together with PyRats and `examples/crew-v1.json`**, see `docs/crew-format.md`.
  - `services/storyChapters.ts`: Story › Chapters tree (`buildChapterTree`, `createChapter`, `moveChapter`, `deleteChapter`), links written as `@[label](kind:id)` (`parseChapterContent`, `resolveMention`, `findBrokenMentions`) and `generateStoryMarkdown`. Chapter text is plain text and is never rendered as HTML.
  - `data/starterRules.ts`: the starter rule book, added only on request (`load_starter_rules`, **Load starter rules**).
  - `services/playerView.ts`: what players may see (`isEventVisibleToPlayers`, `filterMapForPlayers`, `buildPlayerTableState`), used by the player API, the player MCP, `get_player_view` and **Preview as player**.
  - `services/tiles/*`: tile boards. `catalog.ts` (terrains, tiles, objects: the only place where pieces are declared), `layout.ts` (sockets, rotation, `validateBoard`, `fittingTiles`), `generator.ts` (themes, sketches, painting, gap filling), `stage.ts` (light, weather, entrance, objects, GIF overlays, zones, effects), `boardOps.ts` (every edit as a pure `MapData → MapData` function), `lighting.ts` and `softRender.ts` (still picture). Read [docs/tiles.md](docs/tiles.md) before you design a board or add a piece.
- **Living board (`components/board/*`)**: `engine.ts` + `shaders.ts` + `motion.ts` draw the board with WebGL2 (tiles, light, water, lava, wind, weather, entrances, effects); `OverlayLayer.tsx` lays GIFs over it; `BoardPanel.tsx` is Map › Board; `BoardScreen.tsx` is the projector screen (`/?screen=board`). Image maps use the same engine once **Living board** is on. `MapData.image` always holds a picture of the board: `server/boardRendering.ts` redraws it after each edit (no undo step), so exports, PyRats and browsers without WebGL need nothing special.
- **Shared UI state (`WorkspaceUIState` in `types.ts`)**: `view` (setup / editor = Map / timeline / story / compendium / table / export), Compendium tab and filters (`compendiumTab`, `compendiumFilters`), open chapter (`focusedChapterId`), turn filter, current turn, playback, focused hex/event, measurement, active tool, sidebar tab, timeline tab and filters, story mode / beat / line / auto-play, layers, event filters, open event dialog (`eventEditor`) and one-shot camera commands (`viewportCommand`) and board effects (`boardEffect`), both identified by a `nonce`.
- **Workspace store (`server/workspaceStore.ts`)**: authoritative `mapData` + `uiState`, SSE broadcast, **shared undo/redo history** (browser and agents use the same stack; rapid browser syncs are coalesced), `lastAgentActivityAt` (drives the "Agent active" badge) and **turn playback** (the server advances `currentTurn` while `isPlaying`, so every screen moves together).
- **Session store (`server/sessionStore.ts`)**: room code, players (token per seat) and the Game Master key (`HEXMAP_GM_KEY` or random, printed at startup).
- **Root in the browser (`Root.tsx`)**: decides the seat: Game Master app (`App.tsx`), player app (`components/PlayerApp.tsx`) or join screen (`components/session.tsx`).
- **Server-side rendering (`server/imageRendering.ts`)**: procedural map images and PNG map export via `@resvg/resvg-js`, so agents get the same outputs as the browser.
- **MCP server (`mcp/createMcpServer.ts`)**: all MCP tools, resources and prompts (Game Master). Every tool call marks agent activity.
- **Player MCP server (`mcp/createPlayerMcpServer.ts`)**: read-only tools for players' agents (`get_table_state`, `list_visible_events`, `inspect_hex`), filtered like the player app.
- **Transports**
  - Streamable HTTP: `POST /mcp` on the Express server (`server.ts`, port 3000). Game Master only: loopback, or the key in `X-GM-Key` / `Authorization: Bearer`.
  - Player HTTP: `POST /mcp/player?token=<token>` (token from `POST /api/table/join`).
  - Stdio: `npm run mcp` (`mcp/stdio.ts`). When a local HTTP server is running it bridges to it (shared state and shared undo history); otherwise it runs standalone.
- **Browser sync (`App.tsx`)**: subscribes to `GET /api/workspace/stream` (SSE); pushes UI state on every change and the map only when it actually changed (`POST /api/workspace`); undo/redo call `POST /api/workspace/undo|redo`.

## 2. UI vocabulary (use the same words in UI, tool descriptions and docs)

| Term | Meaning | Code / MCP name |
| --- | --- | --- |
| Map (workspace) | Canvas editor with sidebar and timeline bar | `View.Editor` (`'editor'`) |
| Timeline (workspace) | Schedule matrix, event manager, phases, alerts | `View.Timeline`; tabs `matrix` (Schedule), `manage` (Events), `milestones` (Phases), `alerts` |
| Story (workspace) | Dialogue beats: Play, Edit, Cast, Chapters | `View.Story`; modes `player`, `editor`, `cast`, `chapters` |
| Compendium (workspace) | Items and Rules of the game | `View.Compendium`; tabs `items`, `rules` |
| Game table (workspace) | Used while playing: room code and players, projector effects, PyRats pairing and adventure QR | `View.Table` (`'table'`) |
| Item | Equipment, consumable or artefact in the Compendium; can be carried | `GameItem`, `*_item` tools |
| Rule | Entry of the rule book; **active** rules are in play and visible to players | `GameRule` (`isActive`), `*_rule` tools |
| Chapter / scene | Part of the written story (scenes are sub-chapters) | `StoryChapter`, `*_chapter` tools |
| Link (in a chapter) | Reference to an event, cast member, item, rule, region or chapter inside chapter text | `@[label](kind:id)` |
| Character sheet | Stats of a cast member (level, health, strength, dexterity, cunning, base die) | `ReferenceCharacter.stats` |
| Inventory | Items a cast member carries, with quantities | `ReferenceCharacter.inventory`, `change_inventory` |
| Follow-up | Event linked after another; **Create and link follow-up** makes one | `linkedEventIds`, `create_event` (`followUpOf`) |
| Event | Anything placed on a hex (never "annotation" or "note" in the UI) | `Annotation`, `*_event` tools |
| Phase | Named span of turns on the timeline | `TimelineMilestone`, `*_milestone` tools |
| Cast / cast member | Characters that speak in dialogues | `ReferenceCharacter`, `*_character` tools |
| Story beat | An event with a dialogue, in linear order | `dialogue.linearOrder` |
| Selected hex | Hex chosen with the Select tool; shown in the sidebar panel | `focusedHexId`, `select_hex` |
| New map | Close the current map (kept as a draft, undoable) | `reset_workspace` |
| Game Master | Builds the map, runs the timeline, sees everything | loopback or Game Master key; `/mcp` |
| Player | Joins with the room code; read-only map on the Game Master's turn | `PlayerApp`, `/api/table/*`, `/mcp/player` |
| Room code | 6-character code players use to join; **New room code** disconnects everybody | `get_session`, `rotate_room_code` |
| Game Master key | Secret that makes another device a Game Master | `X-GM-Key`, never returned by MCP |
| Hidden from players | Story-critical event or region only the Game Master sees | `hiddenFromPlayers` |
| Preview as player | The Game Master sees the map exactly as players do | `layers.previewPlayerView`, `get_player_view` |
| Story thread | Line of the story an event belongs to; a lane in the Story flow | `thread` |
| Story flow | Timeline tab: threads as lanes, follow-up links as arrows | `timelineTab: 'flow'`, `get_story_flow` |
| Decision | The choice written on a follow-up link; an event with several follow-ups is a decision point | `linkLabels`, `link_events` (`decision`) |
| Tile board | Map built from catalogue pieces that fit together; the alternative to an image map | `MapData.board`, `create_tile_board` |
| Tile | One hexagonal piece of the catalogue, with a rotation | `TileDef`, `place_tile` |
| Terrain | What a tile corner is made of (grass, sand, lava...) | `TerrainId`, `paint_board_terrain` |
| Special place / landmark | Tile with scenery: village, altar, shipwreck... | tag `landmark` |
| Line | Path, river, city wall, cave tunnel or dungeon corridor drawn from hex to hex | `EdgeFeature`, `draw_board_line` |
| Zone | Hexes on fire, flooded, frozen or poisoned until somebody cleans them | `BoardZone`, `save_board_zone` |
| Living board | Wind, waves, light and weather moving on the map | `BoardStage.alive`, `set_board_stage` |
| Object | Free-standing piece (chest, portal...) that appears and vanishes by magic | `BoardObject`, `save_board_object` |
| Animated overlay | GIF laid over a hex, a region or the whole board | `BoardOverlay`, `save_board_overlay` |
| Entrance | How the board builds itself (fall from the ceiling, magic...) | `BoardStage.entrance` |
| Board effect | One-shot effect everybody sees (earthquake, meteor, ghost...) | `boardEffect`, `play_board_effect` |
| Projector screen | Only the board, full screen | `/?screen=board` |
| Merge | An event several links arrive at: threads join there | `StoryFlowNode.isMerge` |

## 3. Complete Interactive Capability ↔ MCP Tool Matrix

| UI area | Person's interaction | MCP tool / resource |
| --- | --- | --- |
| **Index** (left column; top bar on narrow screens) | Open any workspace or section (Map, Timeline, Story, Compendium, Game table, Export) | `navigate`, `set_workspace_view` |
| Index | New map (with confirmation) | `reset_workspace` (undo with `undo`) |
| Header | Undo / Redo (sidebar buttons, Ctrl+Z / Ctrl+Shift+Z) | `undo`, `redo` |
| Index | "Saved" / "Agent active" status | `get_workspace_state` (`history`, `version`) |
| Index | Language selector (Game Master screens) | `set_language` (`auto`, `en`, `es`) → `uiState.locale` |
| Index › room code, Game table | Game session: room code, invite link, players online | `get_session` |
| Game session | Remove a player / New room code | `remove_player`, `rotate_room_code` (not undoable: players must join again) |
| Game session | Preview as player | `set_layer_visibility` (`previewPlayerView`), `get_player_view` |
| **Setup** | Procedural map (theme, seed, aspect ratio) | `create_procedural_map` |
| Setup › Tile board | Theme, size, outline, orientation, seed, special places, roads and rivers; or draw it with letters | `create_tile_board` (`theme` or `sketch`; `encounter` saves it as an encounter), `list_board_catalogue` |
| Setup | AI map from a prompt | `generate_ai_map` |
| Setup | Upload an image | `create_map` (`imageDataUrl`) |
| Setup | Load a `.json` project | `import_map_json` |
| Setup | Hex size, orientation, grid color/opacity, map name | `create_map`, `update_map_config` |
| **Map › canvas** | Select / Pan / Measure tools (keys 1-3) | `set_active_tool` |
| Map › canvas | Click a hex (select) / arrow keys | `select_hex`, `inspect_hex` |
| Map › canvas | Double-click a hex / "Add event" / edit an event (event dialog) | `open_event_editor`, `close_event_editor`, `create_event`, `update_event`, `delete_event` |
| Map › selected hex | Place an event here (category seals open the event dialog with that category) | `create_event` (`hexId`, `category`) |
| Map › canvas | Measure distance between two hexes | `measure_hex_distance` |
| Map › canvas | Zoom in/out, fit, center (wheel, +/−/0 buttons) | `control_viewport` |
| Map › Layers menu | Grid, coordinates, regions, region tint, event links, story path, grid opacity, hover magnifier | `set_layer_visibility` |
| Map › sidebar | Events / Regions / Board tabs | `navigate` (`sidebarTab`) |
| Map › Events tab | Search, status and category filters, "Show everything" | `set_event_filters` |
| Map › Events tab | List events, jump to one | `list_events`, `select_hex` |
| Map › Regions tab | Create region (paint hexes), edit, recolor, delete | `create_region`, `update_region`, `delete_region` |
| Map › Regions tab | Click a region to center it | `control_viewport` (`center_region`) |
| **Map › Board** | Effects: build the board, take it away, earthquake, meteor, ghost... on the selected hex | `play_board_effect` |
| Map › Board | How the board appears; light, weather, wind, joints, depth | `set_board_stage`, `get_tile_board` |
| Map › Board › Tiles | Paint a terrain, remove a tile, fill the holes | `paint_board_terrain`, `remove_tiles`, `fill_board_gaps` |
| Map › Board › Tiles | Drag a path, river, city wall, cave tunnel or dungeon corridor; erase a line | `draw_board_line` |
| Map › Board › Zones | Paint fire, water, ice or poison; strength, from a turn, hide from players, clean | `save_board_zone`, `remove_board_zone` |
| Map › Board › Tiles | Tiles that fit on the selected hex; transparency and height | `list_fitting_tiles`, `place_tile`, `set_tile_look` |
| Map › Board › Tiles | Shuffle, change theme | `redesign_board` |
| Map › Board › Objects | Place, show from a turn, hide from players, remove | `save_board_object`, `remove_board_object` |
| Map › Board › Animated overlays | Library or your own GIF; where, size, opacity, blend, turn, visibility | `save_board_overlay`, `remove_board_overlay` |
| Map › spatial queries | Neighbours / radius, list hexes | `get_hexes_in_radius`, `list_hexes` |
| **Map › timeline bar** | All turns / By turn, previous / next, pick a turn | `set_active_turn`, `control_playback` |
| Map › timeline bar | Play / pause (P) | `control_playback` |
| Map › timeline bar | Alerts badge | `navigate` (`timelineTab: 'alerts'`), `get_coordination_alerts` |
| **Timeline** | Tabs Schedule / Story flow / Events / Phases / Alerts | `navigate` (`timelineTab`) |
| Timeline › Story flow | See threads, merges and decisions; open an event; Copy as Mermaid | `get_story_flow` (`format` json or mermaid, `includeHidden`, `open`), `export_map` (`story_flow_mermaid`), `open_event_editor` |
| Timeline › Story flow | Click an empty place to add an event in that thread and turn; click a turn to go to it | `create_event` (`thread`, `turnActivation`), `set_active_turn` |
| Event dialog | Story thread, Hidden from players, decision on each follow-up link | `create_event` / `update_event` (`thread`, `hiddenFromPlayers`, `linkLabels`), `link_events` (`decision`), `batch_update_events` (`thread`, `hiddenFromPlayers`) |
| Region form | Hidden from players | `create_region` / `update_region` (`hiddenFromPlayers`) |
| Timeline | Filter bar (search, status, priority, category, group by) | `set_timeline_filters`, `list_events` |
| Timeline › Schedule | Shift an event earlier/later, edit, open dialogue | `update_event`, `batch_update_events`, `open_event_editor`, `focus_dialogue` |
| Timeline › Events | Quick-add, multi-select batch status / shift / delete | `create_event`, `batch_update_events` |
| Timeline › Events | Link follow-up events | `link_events` |
| Timeline › Phases | Turn unit, horizon (max turn), playback speed | `update_timeline_config` |
| Timeline › Phases | Add / delete phases (agents can also edit) | `create_milestone`, `update_milestone`, `delete_milestone` |
| Timeline › Alerts | Overload / stacking / horizon diagnostics, follow-up scheduled before its cause; edit/delete regions | `get_coordination_alerts`, `hexmap://workspace/alerts`, `update_region`, `delete_region` |
| **Story** | Play / Edit / Cast modes | `navigate` (`storyMode`) |
| Story › Play | Select beat, previous/next line or beat, auto-play | `focus_dialogue` (`lineIndex`, `autoPlay`) |
| Story › Play | Locate beat on the map | `select_hex` / `control_viewport` |
| Story › beats rail | Reorder beats | `reorder_linear_dialogues` |
| Story › Edit | Create/replace dialogue, scene GIF, audio track, transcript | `set_event_dialogue`, `delete_event_dialogue` |
| Story › Edit | Add / edit / delete lines | `add_dialogue_line`, `update_dialogue_line`, `delete_dialogue_line` |
| Story › Edit | AI script, AI GIF, AI voice audio | `generate_ai_dialogue`, `generate_ai_gif`, `generate_ai_dialogue_audio` |
| Story › Cast | List / add / edit / delete cast members (GIF, voice) | `list_characters`, `create_character`, `update_character`, `delete_character`, `hexmap://workspace/characters` |
| Story › Cast | Character sheet (stats), gallery, inventory (give / take items) | `create_character` / `update_character` (`stats`, `gallery`, `inventory`), `change_inventory` |
| Story › Cast | Player, rival, worn items, wounds, courage, coins, experience, training, states, notes | `create_character` / `update_character` (`player`, `opponent`, `condition`, `equipment`), `change_equipment`; `list_characters` returns the computed values |
| Story › Cast | Load the PyRats crew | `load_pyrats_crew` (undoable) |
| PyRats › Compartir personajes | Bring or send every character sheet (`/api/play/crew`) | `get_crew`, `change_crew` |
| Compendium › Items | Slot, rarity, bonuses, weight, use, short sentence | `create_item` / `update_item` (`slot`, `rarity`, `bonuses`, `weight`, `use`, `kidText`) |
| **Story › Chapters** | Open a chapter or the Story summary | `navigate` (`chapterId`, `null` = summary), `create_chapter` (`open`) |
| Story › Chapters | Add chapter / scene / after; edit title, text, map event; delete | `create_chapter`, `update_chapter`, `delete_chapter` (undoable) |
| Story › Chapters | Move up / down, indent / outdent | `move_chapter` (`direction`, `parentId`, `index`) |
| Story › Chapters | Insert link, read links, broken links; Story summary | `update_chapter` (`@[label](kind:id)`), `list_chapters` (`links`, `brokenLinks`), `set_story_summary` |
| **Compendium** | Items / Rules tabs; search, tag, category and status filters | `navigate` (`compendiumTab`), `set_compendium_filters` |
| Compendium › Items | Add / edit / delete items (image, price, minimum level, tags, rules); who carries it | `list_items`, `create_item`, `update_item`, `delete_item` |
| Compendium › Items | Item tags: add, rename, delete | `manage_item_tags` |
| Compendium › Rules | Add / edit / delete rules, activate / deactivate | `list_rules`, `create_rule`, `update_rule` (`isActive`), `delete_rule` |
| Compendium › Rules | Rule categories: add, rename, delete; Load starter rules | `manage_rule_categories`, `load_starter_rules` |
| PyRats > Historia > Reglas de juego (máster vinculado) | Read and sync; add, edit, activate/deactivate, delete or load PyRats defaults | `get_adventure_rules`, `change_adventure_rules` (shared rule book, validated revision; HTTP and bridged stdio) |
| Event dialog | Create and link follow-up | `create_event` (`followUpOf`, `decision`) |
| **Export** | JSON project, PNG image (layers, turn filter), Markdown legend, CSV schedule, dialogues Markdown, Story chapters Markdown, Compendium Markdown | `export_map` (`json`, `png`, `markdown`, `csv`, `dialogues_markdown`, `story_markdown`, `compendium_markdown`), `hexmap://workspace/story.md`, `hexmap://workspace/compendium.md`, `hexmap://workspace/legend.md`, `hexmap://workspace/schedule.csv`, `hexmap://workspace/dialogues.md` |
| Any | Read the whole workspace + UI state | `get_workspace_state`, `hexmap://workspace/current` |
| **PyRats short game (Game Master)** | Read phase, round, initiative, positions, health, discoveries, scene elements, inventory, log and result | `get_pyrats_game` |
| PyRats short game (Game Master) | Set up pieces, move, attack, retreat an enemy, advance, change phase, discover a hex, place doors/chests/caches, force/open/search/take, grant loot, add a note or finish | `act_pyrats_game` (shared action schema and rules; no automatic turns or attacks) |
| **PyRats audio (Game Master)** | Check availability of explicitly configured local speech processing; delete a known session in the current room | `get_pyrats_audio_status`, `delete_pyrats_audio_session` (HTTP and bridged stdio). Live consent, raw capture, and transcript display stay on the paired recording device. |
| **Projection (Game Master)** | Read board, ambient, queued effects, and trigger rules | `get_projection_state` |
| Projection (Game Master / paired PyRats) | Enable/disable ambient layers or trigger Birds/Burst on a native hex | `send_projection_effect` |
| Projection (Game Master) | Configure or replace automatic effects by turn or revealed annotation | `set_projection_rules` |
| Projection (device pairing) | Pair a controller and read-only observer via separate scoped credentials | Enter credentials explicitly; use the corresponding effect/rules/read tools without exposing a pairing secret in MCP |
| **Player** | Join with the room code and a name | `POST /api/table/join` → token |
| Player | Read-only map on the Game Master's turn; inspect a hex; list what is visible | `/mcp/player`: `get_table_state`, `list_visible_events`, `inspect_hex` |
| Player | Rules in play (active rules, search, category) | `/mcp/player`: `list_rules` |
| Player | Layers (grid, coordinates, region tint, opacity), camera, selection | Local to the player's device (see exceptions) |

**Documented exceptions (browser-only by nature):** mouse hover preview and hover magnifier rendering, tooltips, toasts, folding the index to icons, onboarding guide, keyboard-shortcuts dialog, microphone recording in Story › Edit (agents pass `audioUrl` data URLs or use `generate_ai_dialogue_audio`), OS file pickers (agents pass data URLs / JSON), file downloads (agents receive the content from `export_map`), the browser-local "Resume your last map" draft (`localStorage`; agents use the live server workspace instead), **the projector screen's own adjustment** (zoom, position, turn, mirror, grid, labels: each projector keeps its own), **each player's own view** (language, layers, camera and selection live on the player's device; players never change the shared workspace), the join screen and typing the Game Master key (agents authenticate with the key or the player token instead).

| Encounters | Preview/open a linked map, return to overview, import or replace, delete | `list_encounters`, `get_encounter`, `save_encounter`, `delete_encounter`, `select_encounter` (GM; mobile uses `/api/play/encounter` with a paired key) |
| Encounters | Inspect a revealed child without switching the room | Player MCP `inspect_encounter` and authenticated `/api/table/encounter/:id`; only unlocked metadata |

## 4. Security & Quality Rules for MCP Extensions

- Validate every MCP tool argument with `zod` before mutating state.
- Keep secrets (`GEMINI_API_KEY`) strictly on the server; never expose keys in MCP responses, resources, or client bundles.
- Destructive tools must be reversible through the shared history (`undo`) or explicitly say they are not.
- Always run `npm run lint` (`tsc --noEmit`) and `npm run build` after modifying shared core, UI state or MCP files.

## 5. Languages (i18n)

- The interface is translated with `t()` from `i18n/index.ts`. The key is the English sentence itself, and values go in `{placeholders}`: `t('Event "{name}" deleted', { name })`. Never build a sentence by joining translated fragments, because word order changes between languages.
- Texts that come from data constants (categories, statuses, priorities, turn units, themes…) stay in English in the data and are translated where they are shown: `t(EVENT_STATUS_META[s].label)`.
- Server and MCP text stays in English. Shared domain helpers that produce visible text take a translator argument (e.g. `formatTurnActivation(ta, label, t)`).
- Each language has its own dictionary (`i18n/es.ts`). To add one: copy `es.ts`, translate the values, add it to `LOCALES` and run `npm run i18n:check` (it must report 0 missing).
- The Game Master's language is shared UI state (`uiState.locale`, `set_language`); `''` means "follow the browser". Each player chooses their own on their device.

## 5b. Look and feel

The interface has its own visual system (leather, parchment, linen, wax seals), described in [docs/ui-rpg.md](docs/ui-rpg.md). Build new screens with its materials and `components/rpg.tsx`. Do not add a second icon set, web fonts loaded from another server, or bare utility-coloured cards.

## 6. Roles and game sessions

- **Game Master**: requests from the server's own machine (loopback) or carrying the Game Master key (`X-GM-Key` header, `Authorization: Bearer`, or `?gmKey=` for EventSource). Everything under `/api/workspace`, `/api/gemini`, `/api/session` and `/mcp` requires it (`requireGm` in `server.ts`).
- **Players**: `POST /api/table/join { code, name }` returns a token. With it they read `/api/table/state`, `/api/table/image`, `/api/table/stream` (SSE) and `/mcp/player`. **New room code** and **Remove** invalidate tokens and send a `kicked` event.
- What players receive is built only by `services/playerView.ts`: the Game Master's current turn; events active on that turn that are neither hidden nor cancelled, without their dialogues; regions that are not hidden; and phases that have started, without their notes; and the **active** rules with their categories. The cast, character sheets, items, inventories, chapters and the story summary are never sent. When you add fields to events or regions, decide whether players may see them and update `filterMapForPlayers`.
- Never return the Game Master key from MCP tools or resources.


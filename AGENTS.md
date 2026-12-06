# AGENTS.md — Hex Map Creator Engineering & MCP Contract

This document defines mandatory engineering rules for any human developer or AI coding agent working on **Hex Map Creator**.

## 1. Mandatory MCP Parity Rule

**Every feature, workflow, or interactive capability in this application MUST have full support in the Model Context Protocol (MCP) server.**

- Any action a human user can perform in the UI (map setup, grid configuration, hex inspection, distance measurement, event creation/editing/linking/batching, timeline playback & milestones, region painting/editing, and exports) **must** be exposed as a typed MCP tool or resource so an external AI agent can operate the application end-to-end via MCP.
- Whenever a new feature or UI control is added or modified:
  1. Implement the pure domain logic in a shared isomorphic module (`services/hexCore.ts`) usable by both the browser React client and the Node.js server/MCP runtime.
  2. Expose or update the corresponding MCP tool(s) and/or resource(s) in `mcp/createMcpServer.ts` with strict `zod` input validation and descriptive schemas.
  3. Ensure state mutations propagate through the shared workspace store (`server/workspaceStore.ts`) so live browser sessions update automatically via SSE (`/api/workspace/stream`) when an agent drives the app via MCP, and vice versa.
  4. Verify both transports (**HTTP Streamable MCP** at `POST /mcp` on port `3000` and **Stdio MCP** via `npm run mcp`) compile cleanly and pass runtime verification.

## 2. Architecture Overview

- **Shared Domain Core (`services/hexCore.ts`)**: Pure TypeScript hex math (`generateHexGrid`, `getHexVertices`, `getHexDistance`, `getHexNeighbors`, `getHexesInRadius`), turn-activation evaluation (`isAnnotationActiveOnTurn`, `doesAnnotationTriggerOnTurn`), coordination conflict detection (`getCoordinationAlerts`), linear dialogue sequencing & sanitization (`getLinearDialogueEvents`, `syncDialogueFullText`, `isSafeMediaUrl`), and text exports (`generateMarkdownLegend`, `generateCsvSchedule`, `generateDialoguesMarkdown`).
- **Workspace Store (`server/workspaceStore.ts`)**: Authoritative server-side state holding `mapData` (`MapData | null`) and `uiState` (`view`, `turnFilterEnabled`, `currentTurn`, `focusedHexId`, `focusedEventId`, `measureHexIds`, `focusedDialogueEventId`, `activeDialogueLineIndex`), plus subscriber broadcast hooks for real-time UI synchronization.
- **MCP Server (`mcp/createMcpServer.ts`)**: Registers all MCP **Tools**, **Resources**, and **Prompts** using `@modelcontextprotocol/sdk`.
- **MCP Transports**:
  - **Streamable HTTP (`POST /mcp`, `GET /mcp`, `DELETE /mcp`)** mounted directly on the Express server (`server.ts`, port `3000`).
  - **Stdio (`mcp/stdio.ts`, script `npm run mcp`)** for local CLI and desktop MCP clients (bridges to the running HTTP workspace when available, or operates standalone).
- **Browser Sync (`App.tsx` + `components/MapEditor.tsx`)**: Subscribes to `/api/workspace/stream` (SSE) and pushes local edits to `/api/workspace` so human users and MCP agents can collaborate on the same live map seamlessly.

## 3. Complete Interactive Capability ↔ MCP Tool Matrix

| UI Area | User Interaction | MCP Tool / Resource |
| --- | --- | --- |
| Workspace & Setup | View current map state & stats | `get_workspace_state`, `hexmap://workspace/current` |
| Workspace & Setup | Create new hex map / grid from config | `create_map` |
| Workspace & Setup | Update map name, hex size, orientation, grid style | `update_map_config` |
| Workspace & Setup | Generate AI SVG map via Gemini | `generate_ai_map` |
| Workspace & Setup | Import / load `.json` project | `import_map_json` |
| Workspace & Setup | Reset / clear workspace | `reset_workspace` |
| Viewport & Navigation | Switch view, focus hex/event, toggle turn filter | `set_workspace_view` |
| Hex Grid & Spatial | List hexes (optional region/bounds filter) | `list_hexes` |
| Hex Grid & Spatial | Inspect hex details, regions, active events | `inspect_hex` |
| Hex Grid & Spatial | Measure hex distance & show line on map | `measure_hex_distance` |
| Hex Grid & Spatial | Find neighbors or hexes within radius | `get_hexes_in_radius` |
| Events & Notes | List/filter events by turn, status, priority, category, region | `list_events` |
| Events & Notes | Create event/note on any hex | `create_event` |
| Events & Notes | Update event title, notes, category, status, priority, schedule | `update_event` |
| Events & Notes | Delete event (and prune dangling links) | `delete_event` |
| Events & Notes | Link/unlink follow-up event dependencies | `link_events` |
| Events & Notes | Batch status change, turn shift, or deletion | `batch_update_events` |
| Timeline & Phases | Configure turn unit, horizon (`maxTurn`), playback speed | `update_timeline_config` |
| Timeline & Phases | Set active turn / All Turns mode | `set_active_turn` |
| Timeline & Phases | Create / delete timeline milestones & phases | `create_milestone`, `delete_milestone` |
| Coordination & Alerts | Run overload/stacking/horizon diagnostics | `get_coordination_alerts`, `hexmap://workspace/alerts` |
| Regions | List regions with hex & event counts | `list_regions` |
| Regions | Create region with hexes and color | `create_region` |
| Regions | Rename, recolor, add/remove hexes in region | `update_region` |
| Regions | Delete region | `delete_region` |
| Reference Cast | List, create, update, or delete reference characters (with GIFs & voices) | `list_characters`, `create_character`, `update_character`, `delete_character`, `hexmap://workspace/characters` |
| Event Dialogues | List linear story beats & dialogues | `list_dialogues` |
| Event Dialogues | Create/replace event dialogue (scene GIF, audio track, text, lines) | `set_event_dialogue` |
| Event Dialogues | Add, edit, or delete individual dialogue lines | `add_dialogue_line`, `update_dialogue_line`, `delete_dialogue_line` |
| Event Dialogues | Clear event dialogue or reorder linear story beats (`#1..#N`) | `delete_event_dialogue`, `reorder_linear_dialogues` |
| Event Dialogues | Open & focus live Cutscene Player / Dialogue Studio on a beat/line | `focus_dialogue`, `set_workspace_view` |
| AI Story & Media | Generate AI script from cast, animated `.gif`, or speech `.wav` audio | `generate_ai_dialogue`, `generate_ai_gif`, `generate_ai_dialogue_audio` |
| Exports | Export full project JSON, Markdown legend, CSV schedule, or Cast & Dialogues MD | `export_map`, `hexmap://workspace/legend.md`, `hexmap://workspace/schedule.csv`, `hexmap://workspace/dialogues.md` |

## 4. Security & Quality Rules for MCP Extensions

- Validate every MCP tool argument with `zod` before mutating state.
- Keep secrets (`GEMINI_API_KEY`) strictly on the server; never expose keys in MCP responses, resources, or client bundles.
- Always run `npm run lint` (`tsc --noEmit`) and `npm run build` after modifying shared core or MCP files.

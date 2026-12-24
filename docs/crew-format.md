# Characters shared with PyRats

A character has the same sheet in HexGames (Story › Cast) and in the PyRats app. Both keep their own data and exchange it in one JSON format, `hexgames-pyrats-crew` version 1.

| | HexGames | PyRats |
| --- | --- | --- |
| Rules and sums | `services/characterSheet.ts` | `godot/campaign.gd` |
| Read and merge | `services/crew.ts` | `godot/crew_sync.gd` |
| Input checks | `server/crew.ts` | `godot/crew_sync.gd` |
| Tests | `scripts/crew.test.ts` | `godot/test_crew_sync.gd` |

`examples/crew-v1.json` holds a crew and the values each sheet must show. PyRats keeps an identical copy in `godot/test_crew_v1.json`. **Change a rule, a key or a field in both projects together, and copy that file.**

## Contents

- `characters[]`: `id`, `name`, `role`, `player`, `opponent`, `portrait` (0 to 2, or -1), `stats`, `equipment` (slot → item id), `inventory`, `condition` (`wounds`, `courageSpent`, `xp`, `coins`, `training`, `states`, `notes`). Only characters with a sheet are shared.
- `items[]`: every item someone carries, with `slot`, `rarity` (0 to 4), `bonuses`, `weight`, `price`, `use`, `kidText` and `art` (illustration 0 to 47, or -1).
- Ids: `pyrats-<n>` for the 48 PyRats items and `pyrats-crew-<n>` for its three starting characters. Bonus, skill and state keys are the Spanish ones PyRats saves (`dano`, `sigilo`, `envenenado`).
- `baseDie` is one of `d4 d6 d8 d10 d12 d20`. A HexGames sheet with `2d6` travels as `d6` and stays `2d6` here.

## Merging

Characters are matched by id, and by name the first time. Nothing is ever deleted. Images, voices, dialogues, tags and rules stay in HexGames; photos, 3D models, the common hold and what was revealed stay in PyRats. The last copy sent wins for the fields above.

## Endpoints

`GET /api/play/crew` returns `{ revision, crew }`. `POST` takes the same shape and refuses an old `revision` with 409. Both need the Game Master key or the temporary play code (403 without it) and an open map (409). A malformed crew gets 400 and changes nothing. A change is one undo step. The MCP tools are `get_crew`, `change_crew`, `load_pyrats_crew` and `change_equipment`. Players never receive this data.

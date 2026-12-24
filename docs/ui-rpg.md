# Look and feel: the Game Master's table

The interface is a table in a tavern, not a dashboard. Every surface is one of a few materials, and each material has one job.

| Material | Class | Use it for |
| --- | --- | --- |
| Oak | `body` | The table. Only shows between things |
| Leather with a brass frame | `panel` | Tools and navigation: what the Game Master handles |
| Parchment | `paper sheet` (with ink frame), `paper` (plain) | What is written: forms, dialogs, character and rule cards |
| Linen | `linen` | Time: the Story flow tapestry and the Schedule |
| Wax | `CategorySeal` | Event categories, always the same colour and sign |
| Hexagon token | `hex-turn` | Turns |
| Carved slot | `slot` | Items and inventories |
| Red ribbon | `index-link` with `aria-current` | Where you are |

## Rules

- **Colours are tokens.** `index.css` redefines the Tailwind palettes in `@theme` (slate is leather, sky is brass, rose is sealing wax, emerald is moss). `.paper` and `.linen` redefine them again as inks, so the same utility classes stay readable on both. Use the tokens, never hex values, except for fixed wax and wool dyes in `components/rpg.tsx`.
- **Buttons** are `btn` plus `btn-primary`, `btn-quiet` or `btn-danger`. One primary button per surface.
- **Nothing hides.** Every section is listed in `components/CampaignIndex.tsx`. A new section goes there, not in a tab inside a screen.
- **Icons with meaning** use `<Glyph name="…" />`. Plain actions (close, edit, delete) keep the line icons of `components/icons`.
- **Type:** Grenze for titles, Alegreya for story text, Alegreya Sans for everything else. Grenze Gotisch is only for the chapter initial. Capital letters are hard to read in it.
- **Movement** is limited to the glow on the current turn and sheets being laid on the table. `prefers-reduced-motion` turns both off.

## Story flow

Each story thread is a woven band, each turn a column, each follow-up link a cord. A cord between two threads is twisted from both colours. A knot marks a merge and a signpost a decision. An empty place in a band adds an event in that thread and turn.

## Credits

- Icons: [Game Icons](https://game-icons.net) by Lorc, Delapouite and contributors, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). A subset is copied in `components/icons/glyphs.ts`, recoloured, with the original icon names.
- Fonts: Grenze, Grenze Gotisch, Alegreya and Alegreya Sans, SIL Open Font License 1.1, served from this app through Fontsource.
- Textures and frames in `assets/ui` were made for this project.

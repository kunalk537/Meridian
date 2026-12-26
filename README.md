# Meridian

Component search for electrical engineers. Describe the part you need, filter half a
million in-stock parts on any spec, and cost a whole BOM. Your own Claude or ChatGPT can
drive all of it over MCP.

## Run it

Needs Node.js 22.13 or newer (the catalogue uses Node's built-in SQLite).

```sh
npm install
npm run dev          # http://127.0.0.1:3000
```

No keys or account are needed. On first run Meridian downloads a catalogue of every part
JLCPCB / LCSC has in stock (about 36 MB, 260 MB on disk, a couple of minutes to build) into
`.meridian/`. It checks for a new edition every 6 hours while it runs. The data comes from
[jlcparts](https://github.com/yaqwsx/jlcparts) (MIT), which publishes JLCPCB's official parts
list. Until the catalogue is ready, and for current prices and out-of-stock part numbers,
Meridian asks the public [JLCSearch](https://jlcsearch.tscircuit.com) API.

Projects, saved parts and history are kept in `.meridian/data.json` on your machine. The
server listens on 127.0.0.1 only, because a local install has no sign-in.

## What it does

- **Search.** Plain descriptions ("charge a single cell LiPo from USB"), limits by name
  ("Vds > 60V, Rds(on) under 5mΩ"), part numbers in full, in part or misspelt, and
  "alternative to AO3400A". What it understood is shown as limits you can relax, and every
  result shows which it meets, misses or doesn't state.
- **Filters.** Ranges and choices for the specs that matter to each family, with counts over
  every matching part, and sorting on any column.
- **Full specs.** Every attribute the supplier lists, on each result, part page and comparison.
- **Parts.** Price at your quantity including minimum orders, substitutes with the
  differences listed, and side-by-side comparison of up to four parts.
- **BOMs.** Import CSV from KiCad, JLCPCB or a spreadsheet. LCSC and part numbers match
  exactly; bare resistors, capacitors and inductors are matched by value and size for you
  to confirm. Export a JLCPCB BOM, or a full priced CSV.

## Connect Claude or ChatGPT (MCP)

The model runs on your existing plan. Meridian never calls a paid AI API. Open
**Connect AI** in the app for a setup snippet with your key. For Claude Code:

```sh
claude mcp add --transport http meridian http://127.0.0.1:3000/api/mcp --header "Authorization: Bearer <key>"
```

claude.ai and ChatGPT on the web connect from their own servers, so they need Meridian
at a public HTTPS address with Supabase configured for sign-in.

| Tool | What it does |
|---|---|
| `search_components` | Ranked live parts for a need, limits or a part number |
| `get_component_details`, `get_pricing`, `get_datasheet` | One part in detail |
| `find_alternates` | In-stock substitutes and how each differs |
| `check_bom` | Match and price a BOM CSV without saving |
| `list_projects`, `create_project`, `get_project_bom` | Saved projects, live cost, CSV export |
| `import_bom`, `add_to_bom`, `update_bom_line` | Build and edit a BOM |
| `list_providers`, `recent_searches` | Sources and history |

## More sources

Copy `.env.example` to `.env.local` and add keys for any of DigiKey, Mouser, Octopart
(Nexar) or OEMsecrets. Offers for the same part are merged.

## Hosting

Set the Supabase variables and run `supabase/migrations/` to turn on accounts and
per-user storage; `SUPABASE_SERVICE_ROLE_KEY` is required for MCP. Set
`COMPONENTHUB_BASE_URL` to the public address. The parts
catalogue needs a disk that persists, so on Vercel searches use live lookups only. To listen
beyond localhost, run `npm start -- -H 0.0.0.0`; do that only with Supabase configured.

## Code

```
src/lib/domain/   query.ts parses requests, providers/ fetch, specs.ts normalises,
                  rank.ts checks and orders, bom.ts, alternates.ts
src/lib/catalog/  the local parts catalogue: download, storage, search and filters
src/lib/data/     storage (Supabase, or src/lib/local/ on your machine)
src/app/api/      REST routes; [transport]/route.ts is the MCP server
```

`npm run typecheck` and `npm run build` check the project.

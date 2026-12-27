# Meridian

AI part search for electrical engineers. Say what you're building. Claude or ChatGPT asks
what's missing, searches half a million in-stock parts, and recommends one to four with its
reasons. Then cost the whole BOM. Bring your own AI: an API key, or your assistant over MCP.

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

- **Ask.** The AI reads the request, asks follow-up questions when an answer would change the
  choice, shows its searches as they happen, and gives its picks with trade-offs and what to
  confirm in the datasheet. Price, stock and specs come from Meridian, not the model. Reply to
  refine it.
- **Browse.** Plain descriptions ("charge a single cell LiPo from USB"), limits by name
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

## Bring your own AI

**API key.** Paste an Anthropic or OpenAI key under **Add AI**. It is kept in your browser and
sent only to that company. The AI runs in the page and calls Meridian for part data, so the
key never reaches Meridian's server. Signing out removes it.

**MCP.** Or use Meridian from your own assistant, on the plan you already have. Open
**Add AI** in the app for a setup snippet with your key. For Claude Code:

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

To turn on accounts and per-user storage with Supabase:

1. In the SQL editor, run every file in `supabase/migrations/` in order.
2. Under Authentication, set the site URL to Meridian's address and add
   `<address>/auth/callback` to the redirect URLs. Google sign-in needs its provider enabled.
3. Put the three Supabase variables from `.env.example` in `.env.local`. The service role
   (or secret) key is required for MCP and the shared parts library.
4. Run `npm run supabase:check`. It tests every table with two temporary accounts, then
   removes them.

Set `COMPONENTHUB_BASE_URL` to the public address. The parts catalogue is built on a disk
that persists. When Supabase is set up, that server also publishes it (about 70 MB) to a
private `library` bucket, and Vercel loads it from there. Each cold start downloads those
70 MB, which counts towards Supabase's bandwidth. To listen beyond localhost, run `npm start -- -H 0.0.0.0`; do that only with Supabase configured.

## Code

```
src/lib/domain/   query.ts parses requests, providers/ fetch, specs.ts normalises,
                  rank.ts checks and orders, bom.ts, alternates.ts
src/lib/catalog/  the local parts catalogue: download, storage, search and filters
src/lib/data/     storage (Supabase, or src/lib/local/ on your machine)
src/app/api/      REST routes; [transport]/route.ts is the MCP server
```

`npm run typecheck` and `npm run build` check the project.

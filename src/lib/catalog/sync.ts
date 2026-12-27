/**
 * Keeps the local catalogue current.
 *
 * Source: https://github.com/yaqwsx/jlcparts (MIT), which republishes JLCPCB's
 * own component data as static files. A new edition is about 36 MB to download;
 * it is checked against the published checksums, built into a fresh database
 * beside the old one, then swapped in, so search never sees a half-built file.
 * With Supabase set up, each edition is also published there, which is where
 * Vercel, having no lasting disk, loads it from.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, unlinkSync } from "node:fs";
import { mkdir, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "next/server";
import { gunzipSync } from "node:zlib";
import { english, type RawAttr, readAttribute } from "./attributes";
import { Catalog, mpnKey, SCHEMA_VERSION, sqlite } from "./db";
import { canShare, publish, published, pull } from "./remote";

const BASE = "https://yaqwsx.github.io/jlcparts/data/";
const CHECK_EVERY = 6 * 3600_000;
const RETRY_AFTER = 5 * 60_000;

interface Manifest {
  created: string;
  attributesLut: string;
  totalComponents: number;
  categories: { category: string; subcategory: string; componentCount: number; id: number; shards: string[] }[];
  files: Record<string, { sha256: string }>;
}

export interface CatalogStatus {
  /** ready: usable now; building: first download under way; off: live lookups only */
  state: "ready" | "building" | "off";
  parts: number;
  /** When the data was published. */
  as_of: string | null;
  updating: boolean;
  progress: number;
  error?: string;
}

interface State { db: Catalog | null; opened: boolean; running: Promise<void> | null; progress: number; checked: number; error?: string }

// One per process, surviving module reloads in development.
const g = globalThis as { __meridianCatalog?: State };
const state: State = (g.__meridianCatalog ??= { db: null, opened: false, running: null, progress: 0, checked: 0 });

const hosted = () => Boolean(process.env.VERCEL);
export const dataDir = () => process.env.MERIDIAN_DATA_DIR || (hosted() ? join(tmpdir(), "meridian") : join(process.cwd(), ".meridian"));
const enabled = () => (!hosted() || canShare()) && process.env.MERIDIAN_CATALOG !== "off" && sqlite() !== null;
const NAME = /^catalog-(.+)\.sqlite$/;

function openNewest() {
  state.opened = true;
  if (!existsSync(dataDir())) return;
  for (const f of readdirSync(dataDir()).filter((n) => NAME.test(n)).sort().reverse()) {
    try {
      const path = join(dataDir(), f);
      state.db = new Catalog(path, new (sqlite()!.DatabaseSync)(path, { readOnly: true }));
      return;
    } catch { /* older layout or damaged: rebuild */ }
  }
}

/** The catalogue if it is usable now. Starts building or refreshing it when due. */
export function catalog(): Catalog | null {
  if (!enabled()) return null;
  if (!state.opened) openNewest();
  if (!state.running && Date.now() - state.checked > CHECK_EVERY) {
    state.running = update()
      .then(() => { state.error = undefined; state.checked = Date.now(); void share(); })
      .catch((e) => {
        state.error = e instanceof Error ? e.message : String(e);
        state.checked = Date.now() - CHECK_EVERY + RETRY_AFTER;
      })
      .finally(() => { state.running = null; });
    const running = state.running;
    // Serverless hosts pause once a response is sent; ask for time to finish.
    try { after(() => running); } catch { /* not inside a request */ }
  }
  return state.db;
}

/** Waits for a library that is still loading, as on a server that has just started. */
export async function catalogReady(ms = 30_000): Promise<boolean> {
  if (catalog()) return true;
  let timer: NodeJS.Timeout | undefined;
  if (state.running) await Promise.race([state.running, new Promise((r) => { timer = setTimeout(r, ms); })]);
  clearTimeout(timer);
  return state.db !== null;
}

export function catalogStatus(): CatalogStatus {
  const db = catalog();
  return {
    state: db ? "ready" : enabled() ? "building" : "off",
    parts: db?.total ?? 0, as_of: db?.created ?? null,
    updating: state.running !== null && state.progress > 0, progress: state.progress,
    ...(state.error ? { error: state.error } : {}),
  };
}

async function get(name: string, sha?: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(BASE + name, { signal: AbortSignal.timeout(60_000), cache: "no-store" });
      if (!res.ok) throw new Error(`catalogue download failed: ${name} returned ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (sha && createHash("sha256").update(buf).digest("hex") !== sha) throw new Error(`catalogue download failed its checksum: ${name}`);
      return buf;
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

const breathe = () => new Promise<void>((r) => setImmediate(r));

/** Offers this server's edition to hosts that can't build their own. */
async function share() {
  if (hosted() || !canShare() || !state.db) return;
  try {
    if ((await publish(state.db.path, state.db.created)) === "published") console.log("Parts library published to Supabase.");
  } catch (e) {
    console.error("Couldn't publish the parts library:", e instanceof Error ? e.message : e);
  }
}

async function update() {
  if (hosted()) {
    const edition = await published();
    if (!edition) throw new Error("no parts library in Supabase yet: run Meridian once on a computer with the same Supabase keys");
    if (edition.schema !== SCHEMA_VERSION) throw new Error("the parts library in Supabase was built by another version of Meridian");
    if (state.db?.created !== edition.created) await swapIn(edition.created, (tmp) => pull(edition, tmp, (p) => { state.progress = 0.01 + 0.98 * p; }));
    return;
  }
  const manifest = JSON.parse((await get("manifest.json")).toString()) as Manifest;
  if (state.db?.created !== manifest.created) await swapIn(manifest.created, (tmp) => build(manifest, tmp));
}

async function swapIn(created: string, make: (tmp: string) => Promise<void>) {
  state.progress = 0.01;
  try {
    await mkdir(dataDir(), { recursive: true });
    const file = join(dataDir(), `catalog-${created.replace(/[^\d]/g, "").slice(0, 14)}.sqlite`);
    const tmp = join(dataDir(), `catalog-build.${process.pid}.tmp`);
    if (existsSync(tmp)) unlinkSync(tmp);
    await make(tmp);
    state.db?.close();
    state.db = null;
    if (existsSync(file)) unlinkSync(file);
    await rename(tmp, file);
    openNewest();
    for (const f of readdirSync(dataDir())) {
      if ((NAME.test(f) || /^catalog-build/.test(f)) && join(dataDir(), f) !== file) try { unlinkSync(join(dataDir(), f)); } catch { /* still open elsewhere */ }
    }
  } finally {
    state.progress = 0;
    if (!state.db) openNewest();
  }
}

async function build(manifest: Manifest, path: string) {
  const db = new (sqlite()!.DatabaseSync)(path);
  try {
    db.exec(`
      PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA cache_size = -65536;
      CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE section (id INTEGER PRIMARY KEY, grp TEXT, name TEXT, n INTEGER);
      CREATE TABLE maker (name TEXT PRIMARY KEY, n INTEGER);
      CREATE TABLE attr (id INTEGER PRIMARY KEY, name TEXT, text TEXT, unit TEXT, min REAL, max REAL);
      CREATE TABLE part (id INTEGER PRIMARY KEY, lcsc INTEGER, key TEXT, mpn TEXT, mfr TEXT, pkg TEXT, sec INTEGER, descr TEXT, ds TEXT, price TEXT, stock INTEGER, tier INTEGER, joints INTEGER, attrs TEXT);
      CREATE VIRTUAL TABLE fts USING fts5(body, content='', detail=none, tokenize='porter unicode61');
      CREATE VIRTUAL TABLE tri USING fts5(key, content='', detail=none, tokenize='trigram');
      BEGIN;
    `);
    const lut = JSON.parse(gunzipSync(await get(manifest.attributesLut, manifest.files[manifest.attributesLut]?.sha256)).toString()) as RawAttr[];
    const putAttr = db.prepare("INSERT INTO attr VALUES (?, ?, ?, ?, ?, ?)");
    const raw = new Map<number, string>(); // identity attributes, needed as columns
    const text: string[] = [];
    for (let i = 0; i < lut.length; i++) {
      const [name, def] = lut[i];
      if (/^(Manufacturer|Package|Basic\/Extended|Status)$/.test(name)) raw.set(i, `${name[0]}${String(Object.values(def.values)[0]?.[0] ?? "")}`);
      const a = readAttribute(lut[i]);
      text[i] = a && a.unit === undefined ? a.text : "";
      if (a) putAttr.run(i, a.name, a.text, a.unit ?? null, a.min ?? null, a.max ?? null);
      if (i % 5000 === 0) await breathe();
    }
    state.progress = 0.05;

    const putSection = db.prepare("INSERT INTO section VALUES (?, ?, ?, ?)");
    const putPart = db.prepare("INSERT INTO part VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    const putFts = db.prepare("INSERT INTO fts (rowid, body) VALUES (?, ?)");
    const putTri = db.prepare("INSERT INTO tri (rowid, key) VALUES (?, ?)");
    const makers = new Map<string, number>();
    let id = 0;

    const jobs = manifest.categories.flatMap((c) => c.shards.map((s) => ({ c, s })));
    for (const c of manifest.categories) putSection.run(c.id, c.category, c.subcategory, c.componentCount);
    // Fetch a few ahead; insert in order so each section stays contiguous on disk.
    const AHEAD = 8;
    const pending: Promise<Buffer>[] = [];
    for (let i = 0; i < jobs.length; i++) {
      while (pending.length < AHEAD && i + pending.length < jobs.length) {
        const name = jobs[i + pending.length].s;
        const p = get(name, manifest.files[name]?.sha256);
        p.catch(() => {}); // reported when awaited below
        pending.push(p);
      }
      const { c } = jobs[i];
      const lines = gunzipSync(await pending.shift()!).toString().split("\n");
      const col = JSON.parse(lines[0]) as Record<string, number>;
      for (let n = 1; n < lines.length; n++) {
        if (!lines[n]) continue;
        const r = JSON.parse(lines[n]);
        let maker = "", pkg = "", tier = 0;
        const attrs: number[] = [];
        for (const a of r[col.attributes] as number[]) {
          const v = raw.get(a);
          if (v === undefined) attrs.push(a);
          else if (v[0] === "M") maker = v.slice(1);
          else if (v[0] === "P") pkg = english(v.slice(1));
          else if (v[0] === "B") tier = v === "BBasic" ? 2 : v === "BPreferred" ? 1 : 0;
          else if (v !== "SActive") attrs.push(a);
        }
        const mpn = english(String(r[col.mfr] ?? "")).trim() || r[col.lcsc];
        const descr = english(String(r[col.description] ?? "")).replace(/\s+ROHS$/, "");
        const prices = (r[col.price] as { qFrom: number; price: number }[]).map((p) => [p.qFrom, p.price]);
        const key = mpnKey(mpn);
        id++;
        putPart.run(id, Number(String(r[col.lcsc]).slice(1)), key, mpn, maker, pkg, c.id, descr, r[col.datasheet] || "", JSON.stringify(prices), r[col.stock] ?? 0, tier, r[col.joints] ?? 0, JSON.stringify(attrs));
        putFts.run(id, `${mpn} ${key} ${maker} ${c.category} ${c.subcategory} ${pkg} ${descr} ${attrs.map((a) => text[a]).join(" ")}`);
        putTri.run(id, key);
        if (maker) makers.set(maker, (makers.get(maker) ?? 0) + 1);
        if (n % 200 === 0) await breathe(); // keep serving requests meanwhile
      }
      state.progress = 0.05 + 0.9 * ((i + 1) / jobs.length);
      await breathe();
    }
    const putMaker = db.prepare("INSERT INTO maker VALUES (?, ?)");
    for (const [name, n] of makers) putMaker.run(name, n);
    const putMeta = db.prepare("INSERT INTO meta VALUES (?, ?)");
    for (const [k, v] of [["schema", SCHEMA_VERSION], ["created", manifest.created], ["total", String(id)]]) putMeta.run(k, v);
    db.exec("COMMIT; CREATE UNIQUE INDEX part_lcsc ON part (lcsc);");
    await breathe();
    db.exec("CREATE INDEX part_key ON part (key);");
    await breathe();
    db.exec("CREATE INDEX part_sec ON part (sec);");
  } finally {
    db.close();
  }
}

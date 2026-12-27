/**
 * Tests a Supabase project end to end: tables, permissions, sign-in and the parts
 * library bucket. Uses two temporary accounts and removes them afterwards.
 * Run with `npm run supabase:check`.
 */
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anon || !service) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}
const make = (key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = make(service), guest = make(anon);

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
}

async function tempUser() {
  const email = `meridian-check-${randomBytes(6).toString("hex")}@example.com`, password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`couldn't create a temporary account: ${error.message}`);
  const db = make(anon!);
  const signed = await db.auth.signInWithPassword({ email, password });
  return { id: data.user.id, db, error: signed.error?.message };
}

async function main() {
  const users: string[] = [];
  try {
    const a = await tempUser(); users.push(a.id);
    const b = await tempUser(); users.push(b.id);
    check("sign in", !a.error && !b.error, a.error ?? b.error);

    const profile = await a.db.from("profiles").select("id");
    check("signing up creates a profile", profile.data?.length === 1, profile.error?.message ?? "no row");
    const project = await a.db.from("projects").insert({ user_id: a.id, name: "check" }).select("id").single();
    check("create a project", !project.error, project.error?.message);
    const rows: Record<string, object> = {
      saved_parts: { user_id: a.id, provider: "lcsc", part_id: "C1", mpn: "X" },
      search_history: { user_id: a.id, query: "check", providers: ["lcsc"] },
      provider_prefs: { user_id: a.id, provider: "lcsc", enabled: true },
      mcp_api_keys: { user_id: a.id, api_key: `check_${randomBytes(18).toString("hex")}` },
      ai_searches: { user_id: a.id, request: "check" },
      ...(project.data ? { bom_lines: { project_id: project.data.id, mpn: "X" } } : {}),
    };
    for (const [table, row] of Object.entries(rows)) {
      const { error } = await a.db.from(table).insert(row);
      check(`save to ${table}`, !error, error?.message);
    }
    for (const table of ["projects", ...Object.keys(rows)]) {
      const mine = await a.db.from(table).select("*"), theirs = await b.db.from(table).select("*"), out = await guest.from(table).select("*");
      check(`${table}: visible only to its owner`, mine.data?.length === 1 && theirs.data?.length === 0 && !out.data?.length, mine.error?.message ?? theirs.error?.message ?? "wrong rows");
    }
    const ask = await a.db.from("ai_searches").select("id").single();
    if (ask.data) {
      const search_id = ask.data.id, body = { text: "check" };
      const mine = await a.db.from("ai_events").insert({ search_id, kind: "message", body });
      check("reply in an AI search", !mine.error, mine.error?.message);
      const other = await b.db.from("ai_events").insert({ search_id, kind: "message", body });
      check("ai_events: only the owner can add", Boolean(other.error));
      const theirs = await b.db.from("ai_events").select("id");
      check("ai_events: visible only to its owner", !theirs.data?.length, "wrong rows");
    }
    const link = await admin.from("ai_connections").upsert({ user_id: a.id, client: "check" }), seen = await a.db.from("ai_connections").select("client"), fake = await b.db.from("ai_connections").insert({ user_id: b.id, client: "check" });
    check("ai_connections: set by the server, read by the owner", !link.error && seen.data?.length === 1 && Boolean(fake.error), link.error?.message ?? seen.error?.message);
    for (const table of ["mcp_oauth_clients", "mcp_oauth_authz_requests", "mcp_oauth_codes", "mcp_oauth_grants"]) {
      const server = await admin.from(table).select("*").limit(1), user = await a.db.from(table).select("*").limit(1);
      check(`${table}: server only`, !server.error && !user.data?.length, server.error?.message ?? "readable by users");
    }

    const bucket = await admin.storage.getBucket("library");
    check("library bucket exists and is private", bucket.data?.public === false, bucket.error?.message ?? "bucket is public");
    const index = await admin.storage.from("library").download("index.json", {}, { cache: "no-store" });
    if (index.data) console.log(`     parts library published: ${JSON.parse(await index.data.text()).created}`);
    else console.log("     parts library not published yet: start Meridian with these keys and it will be");
  } finally {
    for (const id of users) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) check(`remove temporary account ${id}`, false, error.message);
    }
  }
  console.log(failed ? `${failed} failed` : "Supabase is set up correctly.");
  process.exitCode = failed ? 1 : 0;
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });

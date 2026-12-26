/**
 * The parts library in Supabase Storage. A server with a disk publishes each
 * edition it builds; hosts without one (Vercel) load it from here. Pieces stay
 * under the free plan's 50 MB upload limit.
 */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import { createAdminClient, isServiceRoleConfigured } from "@/lib/supabase/admin";
import { SCHEMA_VERSION } from "./db";

const BUCKET = "library";
const INDEX = "index.json";
const PIECE = 24 * 1024 * 1024;

export interface Edition { schema: string; created: string; pieces: { path: string; sha256: string }[] }

export const canShare = isServiceRoleConfigured;
const bucket = () => createAdminClient().storage.from(BUCKET);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function read(path: string): Promise<Buffer> {
  const { data, error } = await bucket().download(path, {}, { cache: "no-store" });
  if (error) throw new Error(`library storage: ${path}: ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}

/** The edition on offer, or null when nothing has been published. */
export async function published(): Promise<Edition | null> {
  const { data, error } = await bucket().list("", { search: INDEX });
  if (error) throw new Error(`library storage: ${error.message}`);
  if (!data.some((f) => f.name === INDEX)) return null;
  return JSON.parse((await read(INDEX)).toString()) as Edition;
}

/** Writes a published edition to `path` as a ready database. */
export async function pull(edition: Edition, path: string, onProgress: (share: number) => void) {
  async function* pieces() {
    for (const [i, p] of edition.pieces.entries()) {
      const buf = await read(p.path);
      if (sha(buf) !== p.sha256) throw new Error(`library storage: ${p.path} failed its checksum`);
      yield buf;
      onProgress((i + 1) / edition.pieces.length);
    }
  }
  await pipeline(Readable.from(pieces()), createGunzip(), createWriteStream(path));
}

/** Uploads the database at `path` unless storage already has it or newer. */
export async function publish(path: string, created: string): Promise<"published" | "current"> {
  const now = await published();
  if (now && (Number(now.schema) > Number(SCHEMA_VERSION) || (now.schema === SCHEMA_VERSION && now.created >= created))) return "current";
  const folder = `${SCHEMA_VERSION}-${created.replace(/\D/g, "").slice(0, 14)}`;
  const edition: Edition = { schema: SCHEMA_VERSION, created, pieces: [] };

  const put = async (name: string, body: Buffer, contentType: string) => {
    const { error } = await bucket().upload(name, body, { contentType, upsert: true, cacheControl: "0" });
    if (error) throw new Error(`library storage: ${name}: ${error.message}`);
  };
  const flush = async (body: Buffer) => {
    const name = `${folder}/${edition.pieces.length}.gz`;
    await put(name, body, "application/gzip");
    edition.pieces.push({ path: name, sha256: sha(body) });
  };
  await pipeline(createReadStream(path), createGzip({ level: 6 }), async (source: AsyncIterable<Buffer>) => {
    let held: Buffer[] = [], size = 0;
    for await (const chunk of source) {
      held.push(chunk);
      if ((size += chunk.length) >= PIECE) { await flush(Buffer.concat(held)); held = []; size = 0; }
    }
    if (size) await flush(Buffer.concat(held));
  });
  // The index goes last, so readers never see an edition that is half uploaded.
  await put(INDEX, Buffer.from(JSON.stringify(edition)), "application/json");
  const old = now?.pieces.map((p) => p.path).filter((p) => !edition.pieces.some((n) => n.path === p)) ?? [];
  if (old.length) await bucket().remove(old);
  return "published";
}

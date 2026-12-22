import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { dataDir } from "./env";

interface CacheEntry {
  id: string;
  status: string;
  resultUrl: string | null;
  message?: string;
}

interface CacheFile {
  entries: Record<string, CacheEntry>;
}

function cacheFile(): string {
  return path.join(dataDir(), "result-cache.json");
}

function readCache(): CacheFile {
  try {
    return JSON.parse(fs.readFileSync(cacheFile(), "utf8")) as CacheFile;
  } catch {
    return { entries: {} };
  }
}

function writeCache(data: CacheFile): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(cacheFile(), JSON.stringify(data, null, 2));
}

/**
 * Identical inputs must never cost a second credit, so we key on the exact
 * person identity + garment bytes + title. A byte-identical retry hits the cache
 * and skips the API entirely.
 *
 * The person is either the user's uploaded bytes, or — for the second garment of
 * a chained try-on — the previous step's result URL. Both are accepted so a
 * chained run is just as cacheable as a single one.
 */
export function cacheKey(
  person: Uint8Array | string,
  garment: Uint8Array | string,
  title: string,
): string {
  const hash = crypto.createHash("sha256");
  hash.update(typeof person === "string" ? Buffer.from(person) : person);
  hash.update("\u0000");
  hash.update(typeof garment === "string" ? Buffer.from(garment) : garment);
  hash.update("\u0000");
  hash.update(title.trim().toLowerCase());
  return hash.digest("hex");
}

export function getCachedResult(key: string): CacheEntry | null {
  const entry = readCache().entries[key];
  return entry && entry.status === "success" ? entry : null;
}

/** Record which cache key a try-on id belongs to, so polling can finish the entry. */
export function rememberPending(key: string, id: string): void {
  const data = readCache();
  data.entries[key] = { id, status: "pending", resultUrl: null };
  writeCache(data);
}

/** When a poll reports success, promote it into the cache under its key. */
export function recordResult(id: string, entry: Omit<CacheEntry, "id">): boolean {
  const data = readCache();
  let found = false;
  for (const [key, value] of Object.entries(data.entries)) {
    if (value.id === id) {
      data.entries[key] = { id, ...entry };
      found = true;
    }
  }
  if (found) writeCache(data);
  return found;
}

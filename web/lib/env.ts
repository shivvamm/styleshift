import fs from "node:fs";
import path from "node:path";

/**
 * Loads the repo-root `.env` into process.env for server-side code only.
 *
 * Why not let Next.js do it? `next dev` runs from `web/`, so Next would only
 * pick up `web/.env*`. Our key already lives in the root `.env`, so we read that
 * one file ourselves — dependency-free, and it keeps the secret in one place.
 *
 * NEVER import this from a client component: it would try to read the key in the
 * browser. Only route handlers and other `lib/*` server modules use it.
 */

let loaded = false;

function parseEnvFile(contents: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) parsed[key] = value;
  }
  return parsed;
}

function loadRootEnv(): void {
  if (loaded) return;
  loaded = true;
  const root = process.env.STYLESHIFT_ROOT || path.resolve(process.cwd(), "..");
  try {
    const parsed = parseEnvFile(fs.readFileSync(path.join(root, ".env"), "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    // No .env at the repo root — fall back to the process environment.
  }
}

export function env(key: string, fallback = ""): string {
  loadRootEnv();
  const value = process.env[key];
  return value === undefined || value === "" ? fallback : value;
}

/** Accepts either env name, so the existing `.env` works untouched. */
export function clothsyApiKey(): string | undefined {
  return (
    env("CLOTHSY_API_KEY") ||
    env("Clothsy_AI_API_key") ||
    env("CLOTHSY_AI_API_KEY") ||
    undefined
  );
}

/** Mock is the DEFAULT. Real, billable calls require explicitly setting it to 0. */
export function isMockMode(): boolean {
  return env("CLOTHSY_MOCK", "1") !== "0";
}

/** Hard ceiling on real, billable try-ons this project may start. */
export function maxRealTryOns(): number {
  const parsed = Number.parseInt(env("CLOTHSY_MAX_REAL_TRYONS", "5"), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 5;
}

export function segmentationServiceUrl(): string {
  return env("SEGMENTATION_SERVICE_URL", "http://127.0.0.1:8000").replace(/\/$/, "");
}

export function dataDir(): string {
  return path.resolve(process.cwd(), env("DATA_DIR", ".data"));
}

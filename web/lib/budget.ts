import fs from "node:fs";
import path from "node:path";

import { dataDir, maxRealTryOns } from "./env";

/**
 * A persistent ledger of every real, billable try-on this project has started.
 *
 * We only have 100 credits. This counter survives restarts and acts as a hard
 * ceiling independent of what the API reports, so a runaway loop or a bug cannot
 * quietly drain the account during development.
 */

interface Ledger {
  realTryOnsStarted: number;
}

function ledgerFile(): string {
  return path.join(dataDir(), "credit-ledger.json");
}

function read(): Ledger {
  try {
    const parsed = JSON.parse(fs.readFileSync(ledgerFile(), "utf8")) as Partial<Ledger>;
    return { realTryOnsStarted: Number(parsed.realTryOnsStarted) || 0 };
  } catch {
    return { realTryOnsStarted: 0 };
  }
}

function write(ledger: Ledger): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(ledgerFile(), JSON.stringify(ledger, null, 2));
}

export function budget(): { used: number; max: number; remaining: number } {
  const used = read().realTryOnsStarted;
  const max = maxRealTryOns();
  return { used, max, remaining: Math.max(0, max - used) };
}

export function canSpendRealCredit(): boolean {
  const { remaining } = budget();
  return remaining > 0;
}

export function recordRealTryOn(): void {
  const ledger = read();
  ledger.realTryOnsStarted += 1;
  write(ledger);
}

import { ClothsyProvider } from "./clothsyProvider";
import { isMockMode } from "./env";
import { MockProvider } from "./mockProvider";
import type { TryOnProvider } from "./provider";

let cached: TryOnProvider | undefined;

/**
 * The one place that decides real vs mock. Mock is the DEFAULT; the real,
 * billable provider is only used when CLOTHSY_MOCK=0 is set explicitly.
 */
export function getProvider(): TryOnProvider {
  if (!cached) {
    cached = isMockMode() ? new MockProvider() : new ClothsyProvider();
  }
  return cached;
}

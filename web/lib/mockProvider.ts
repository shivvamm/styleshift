import type { CreateTryOnInput, TryOnProvider } from "./provider";
import type { TryOnStart, TryOnState } from "./types";

/**
 * The demo engine. It answers the same interface as the real provider but never
 * touches the network, so the whole pipeline can be built and tested without
 * spending a single one of our 100 credits.
 *
 * Its "results" are an obvious placeholder that says it is not AI — never
 * something we could mistake for a try-on, and never a picture of a person.
 */

interface MockRecord {
  id: string;
  polls: number;
  title: string;
}

interface MockStore {
  images: Map<string, number>;
  records: Map<string, MockRecord>;
  counter: number;
}

// Held on globalThis so dev-server hot reloads don't lose in-flight try-ons.
const store: MockStore = ((globalThis as unknown as { __styleshiftMock?: MockStore })
  .__styleshiftMock ??= {
  images: new Map(),
  records: new Map(),
  counter: 0,
});

function placeholder(title: string): string {
  const safe = title.replace(/[<>&"]/g, "").slice(0, 40);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="1024" viewBox="0 0 768 1024">
<rect width="768" height="1024" fill="#e9e7f2"/>
<rect x="24" y="24" width="720" height="976" fill="none" stroke="#b9b3d6" stroke-width="3" stroke-dasharray="14 10"/>
<text x="384" y="460" text-anchor="middle" font-family="system-ui,sans-serif" font-size="44" font-weight="700" fill="#4b4680">MOCK TRY-ON</text>
<text x="384" y="512" text-anchor="middle" font-family="system-ui,sans-serif" font-size="24" fill="#6b678f">not AI — no credits spent</text>
<text x="384" y="566" text-anchor="middle" font-family="system-ui,sans-serif" font-size="28" fill="#4b4680">${safe}</text>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export class MockProvider implements TryOnProvider {
  readonly kind = "mock" as const;

  async uploadImage(bytes: Uint8Array): Promise<string> {
    const id = `mockimg_${++store.counter}`;
    store.images.set(id, bytes.byteLength);
    return id;
  }

  async createTryOn(input: CreateTryOnInput): Promise<TryOnStart> {
    const id = `mocktryon_${++store.counter}`;
    store.records.set(id, { id, polls: 0, title: input.title ?? "Garment" });
    return { id, status: "pending" };
  }

  async getTryOn(id: string): Promise<TryOnState> {
    const record = store.records.get(id);
    if (!record) {
      return { id, status: "failed", resultUrl: null, message: "Unknown mock try-on." };
    }
    record.polls += 1;
    // Stay pending once so the UI genuinely exercises its polling loop.
    if (record.polls < 2) return { id, status: "pending", resultUrl: null };
    return { id, status: "success", resultUrl: placeholder(record.title) };
  }

  async credits(): Promise<number | null> {
    return null;
  }
}

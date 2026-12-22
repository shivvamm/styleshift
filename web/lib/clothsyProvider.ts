import { clothsyApiKey } from "./env";
import type { CreateTryOnInput, TryOnProvider } from "./provider";
import type { TryOnStart, TryOnState } from "./types";

/**
 * The real Clothsy AI client, via their official `clothsy-ai` SDK.
 *
 * The SDK is imported dynamically so that mock mode never even needs the package
 * present, and so the key can never end up in a client bundle.
 *
 * We deliberately keep a small structural type instead of importing the SDK's
 * types at the top level — it decouples us from SDK type churn.
 */

type ClothsyClient = {
  images: {
    upload(
      data: Uint8Array,
      options?: { filename?: string; contentType?: string },
    ): Promise<{ id: string; expiresAt?: string }>;
  };
  tryons: {
    create(params: Record<string, unknown>): Promise<{ id: string; status: string }>;
    retrieve(id: string): Promise<{
      id: string;
      status: string;
      resultUrl?: string | null;
      message?: string;
    }>;
  };
  account: { credits(): Promise<number> };
};

export class ClothsyProvider implements TryOnProvider {
  readonly kind = "real" as const;
  private clientPromise?: Promise<ClothsyClient>;

  private client(): Promise<ClothsyClient> {
    this.clientPromise ??= (async () => {
      const apiKey = clothsyApiKey();
      if (!apiKey) {
        throw new Error(
          "CLOTHSY_API_KEY is not set. Add it to the repo-root .env and restart.",
        );
      }
      const mod = (await import("clothsy-ai")) as unknown as {
        Clothsy: new (options: {
          apiKey: string;
          timeoutMs?: number;
          maxRetries?: number;
        }) => ClothsyClient;
      };
      return new mod.Clothsy({ apiKey, timeoutMs: 70_000, maxRetries: 2 });
    })();
    return this.clientPromise;
  }

  async uploadImage(bytes: Uint8Array, contentType: string, filename: string): Promise<string> {
    const client = await this.client();
    const uploaded = await client.images.upload(bytes, { filename, contentType });
    return uploaded.id;
  }

  async createTryOn(input: CreateTryOnInput): Promise<TryOnStart> {
    const client = await this.client();
    const created = await client.tryons.create({
      person: input.person,
      garment: input.garment,
      title: input.title,
      consent: true,
      idempotencyKey: input.idempotencyKey,
    });
    return { id: created.id, status: "pending" };
  }

  async getTryOn(id: string): Promise<TryOnState> {
    const client = await this.client();
    const result = await client.tryons.retrieve(id);
    return {
      id: result.id,
      status: result.status as TryOnState["status"],
      resultUrl: result.resultUrl ?? null,
      message: result.message,
    };
  }

  async credits(): Promise<number | null> {
    const client = await this.client();
    return client.account.credits();
  }
}

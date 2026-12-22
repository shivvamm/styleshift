import type { TryOnStart, TryOnState } from "./types";

/**
 * An uploaded image id, or a public HTTPS URL the provider fetches itself.
 *
 * The URL form is what makes a second garment affordable: a finished try-on's
 * `resultUrl` can go straight back in as the next try-on's person, so "top and
 * bottom" is two chained steps without the bytes ever passing through us.
 */
export type ImageRef = { imageId: string } | { url: string };

export interface CreateTryOnInput {
  person: ImageRef;
  garment: ImageRef;
  title?: string;
  idempotencyKey?: string;
}

/**
 * The one seam that matters for cost control: everything above talks to this
 * interface, so swapping the real Clothsy API for the mock engine is a one-line
 * change and never touches the routes or the UI.
 */
export interface TryOnProvider {
  readonly kind: "real" | "mock";
  /** Returns an upload id usable for 24 hours. Uploading is free. */
  uploadImage(bytes: Uint8Array, contentType: string, filename: string): Promise<string>;
  createTryOn(input: CreateTryOnInput): Promise<TryOnStart>;
  getTryOn(id: string): Promise<TryOnState>;
  /** Live credit balance, or null when the provider cannot report one. */
  credits(): Promise<number | null>;
}

export type Slot = "top" | "bottom" | "dress" | "outerwear" | "accessory" | "shoes";

/** One extracted garment. `garmentPng` is what we send to the try-on provider. */
export interface Piece {
  /** Stable id within the current session (assigned client-side). */
  id?: string;
  /** Model class label (e.g. "upper-clothes"). */
  label: string;
  slot: Slot;
  display: string;
  title: string;
  coverage: number;
  bbox: [number, number, number, number];
  /** Which look photo this piece came from (client-side). */
  sourceId?: string;
  sourceName?: string;
  /** RGBA cutout, transparent background — for the UI. */
  previewPng: string;
  /** Same garment flattened onto a neutral background — for the API. */
  garmentPng: string;
}

export interface QualityReport {
  score: number;
  passed: boolean;
  reasons: string[];
  metrics: Record<string, number | string>;
}

export interface ExtractionResult {
  ok: boolean;
  mock?: boolean;
  message?: string;
  quality: QualityReport;
  pieces: Piece[];
  primaryLabel: string | null;
  imageWidth: number;
  imageHeight: number;
}

export type TryOnStatus = "pending" | "success" | "failed";

export interface TryOnStart {
  id: string;
  status: TryOnStatus;
}

export interface TryOnState {
  id: string;
  status: TryOnStatus;
  resultUrl: string | null;
  message?: string;
}

export interface ProviderStatus {
  mode: "real" | "mock";
  realTryOnsStarted: number;
  maxRealTryOns: number;
  remainingRealTryOns: number;
  /** Live credit balance from the provider, or null in mock mode. */
  credits: number | null;
}

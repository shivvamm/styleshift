import { segmentationServiceUrl } from "./env";
import type { ExtractionResult } from "./types";

/**
 * Forwards the look image to the segmentation sidecar.
 *
 * The bytes are streamed straight through and never written to disk: by the time
 * this returns, the only thing that survives is the garment cutout.
 */
export async function extractGarment(look: File): Promise<ExtractionResult> {
  const form = new FormData();
  form.append("image", look, look.name || "look.png");

  let response: Response;
  try {
    response = await fetch(`${segmentationServiceUrl()}/extract`, {
      method: "POST",
      body: form,
    });
  } catch {
    throw new Error(
      "The garment-extraction service is unreachable. Start it with " +
        "`uvicorn app.main:app --port 8000` from the service/ directory.",
    );
  }

  const text = await response.text();
  if (!response.ok) {
    let detail = text;
    try {
      detail = (JSON.parse(text) as { detail?: string }).detail ?? text;
    } catch {
      // not JSON, use the raw body
    }
    throw new Error(`Extraction failed (${response.status}): ${detail}`);
  }

  return JSON.parse(text) as ExtractionResult;
}

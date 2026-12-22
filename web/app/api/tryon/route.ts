import { NextResponse } from "next/server";

import { canSpendRealCredit, recordRealTryOn } from "@/lib/budget";
import { cacheKey, getCachedResult, rememberPending } from "@/lib/cache";
import { friendlyMessage } from "@/lib/errors";
import type { ImageRef } from "@/lib/provider";
import { getProvider } from "@/lib/providers";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_BYTES = 4 * 1024 * 1024; // the provider's own limit

/**
 * A finished try-on's `resultUrl` can be fed straight back in as the next
 * try-on's person, which is how "top and bottom" is done (the API takes one
 * garment per call). Only the provider's own images are accepted, so a caller
 * cannot make the server fetch an arbitrary URL.
 */
function isAllowedPersonUrl(raw: string): boolean {
  if (raw.startsWith("data:image/")) return true; // the mock engine's inline placeholder
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && /(^|\.)fabricvton\.com$/.test(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Step 5 of the pipeline: start one try-on for one garment.
 *
 * Cost discipline lives here:
 *   - consent is required before anything is uploaded;
 *   - a byte-identical person+garment+title returns the cached result for free;
 *   - the idempotency key is derived from that same hash, so a retried click
 *     reuses the original try-on instead of starting (and charging) a new one;
 *   - real, billable calls are refused once the local credit ceiling is hit.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  if (String(form.get("consent")) !== "true") {
    return NextResponse.json(
      { error: "Consent is required: the person must be an adult who agreed to this." },
      { status: 403 },
    );
  }

  const title = String(form.get("title") ?? "Garment").slice(0, 120);

  // --- person: a fresh upload, or the previous step's result ---------------
  const personFile = form.get("person");
  const personUrl = form.get("personUrl");
  let personBytes: Uint8Array | null = null;
  let personContentType = "image/jpeg";
  let personIdentity: Uint8Array | string;

  if (personFile instanceof File) {
    personBytes = new Uint8Array(await personFile.arrayBuffer());
    if (personBytes.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "Your photo is larger than 4 MB." }, { status: 413 });
    }
    personContentType = personFile.type || "image/jpeg";
    personIdentity = personBytes;
  } else if (typeof personUrl === "string" && personUrl.length > 0) {
    if (!isAllowedPersonUrl(personUrl)) {
      return NextResponse.json(
        { error: "`personUrl` must be an image URL from the try-on provider." },
        { status: 400 },
      );
    }
    personIdentity = personUrl;
  } else {
    return NextResponse.json(
      { error: "Provide the person as `person` (file) or `personUrl` (previous result)." },
      { status: 400 },
    );
  }

  // --- garment -------------------------------------------------------------
  let garmentBytes: Uint8Array;
  const garmentPng = form.get("garmentPng");
  if (typeof garmentPng === "string" && garmentPng.length > 0) {
    garmentBytes = new Uint8Array(
      Buffer.from(garmentPng.replace(/^data:image\/png;base64,/, ""), "base64"),
    );
  } else {
    const garment = form.get("garment");
    if (!(garment instanceof File)) {
      return NextResponse.json(
        { error: "Provide the garment as `garmentPng` (base64) or `garment` (file)." },
        { status: 400 },
      );
    }
    garmentBytes = new Uint8Array(await garment.arrayBuffer());
  }
  if (garmentBytes.byteLength > MAX_BYTES) {
    return NextResponse.json(
      { error: "The garment image is larger than 4 MB." },
      { status: 413 },
    );
  }

  const provider = getProvider();
  const contentHash = cacheKey(personIdentity, garmentBytes, title);
  // Mock and real results must never share a cache slot, so the mode is part of
  // the storage key. The raw hash is still what we send as the idempotency key.
  const storeKey = `${provider.kind}-${contentHash}`;
  const cached = getCachedResult(storeKey);
  if (cached) {
    return NextResponse.json({
      id: cached.id,
      status: "success",
      resultUrl: cached.resultUrl,
      mode: provider.kind,
      cached: true,
    });
  }

  if (provider.kind === "real" && !canSpendRealCredit()) {
    return NextResponse.json(
      {
        error:
          "The real try-on budget for this project is used up. Raise " +
          "CLOTHSY_MAX_REAL_TRYONS in .env if you really mean to spend more.",
      },
      { status: 402 },
    );
  }

  try {
    const person: ImageRef = personBytes
      ? { imageId: await provider.uploadImage(personBytes, personContentType, "person.jpg") }
      : { url: personIdentity as string };
    const garment: ImageRef = {
      imageId: await provider.uploadImage(garmentBytes, "image/png", "garment.png"),
    };

    const started = await provider.createTryOn({
      person,
      garment,
      title,
      idempotencyKey: contentHash, // deterministic -> a retry can never double-charge
    });

    if (provider.kind === "real") recordRealTryOn();
    rememberPending(storeKey, started.id);

    return NextResponse.json({ id: started.id, status: started.status, mode: provider.kind });
  } catch (error) {
    return NextResponse.json({ error: friendlyMessage(error) }, { status: 502 });
  }
}

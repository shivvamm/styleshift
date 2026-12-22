import { NextResponse } from "next/server";

import { extractGarment } from "@/lib/segmentation";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED = /^image\/(jpeg|jpg|png)$/i;

/**
 * Step 2 of the pipeline: hand the look to the segmentation service and get back
 * the garment pieces. The look bytes are forwarded and dropped — nothing is
 * written to disk here, so the source photo does not survive the request.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const look = form?.get("look");

  if (!(look instanceof File)) {
    return NextResponse.json({ error: "Attach the look image as `look`." }, { status: 400 });
  }
  if (look.size > MAX_BYTES) {
    return NextResponse.json({ error: "Image is larger than 8 MB." }, { status: 413 });
  }
  if (look.type && !ALLOWED.test(look.type)) {
    return NextResponse.json({ error: "Send a JPEG or PNG image." }, { status: 400 });
  }

  try {
    const result = await extractGarment(look);
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 502 });
  }
}

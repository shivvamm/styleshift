import { NextResponse } from "next/server";

import { recordResult } from "@/lib/cache";
import { friendlyMessage } from "@/lib/errors";
import { getProvider } from "@/lib/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Step 5 continued: the browser polls this every couple of seconds. When the
 * try-on finishes we write it into the result cache so an identical request
 * later is served for free.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const provider = getProvider();

  try {
    const state = await provider.getTryOn(id);

    if (state.status === "success" && state.resultUrl) {
      recordResult(id, { status: "success", resultUrl: state.resultUrl });
    } else if (state.status === "failed") {
      recordResult(id, {
        status: "failed",
        resultUrl: null,
        message: state.message,
      });
    }

    return NextResponse.json(state);
  } catch (error) {
    return NextResponse.json({ error: friendlyMessage(error) }, { status: 502 });
  }
}

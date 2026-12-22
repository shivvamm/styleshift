import { NextResponse } from "next/server";

import { budget } from "@/lib/budget";
import { getProvider } from "@/lib/providers";
import type { ProviderStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Small status endpoint so the UI can show mock/real mode and credit headroom. */
export async function GET() {
  const provider = getProvider();
  const ledger = budget();

  let credits: number | null = null;
  if (provider.kind === "real") {
    try {
      credits = await provider.credits();
    } catch {
      credits = null;
    }
  }

  const payload: ProviderStatus = {
    mode: provider.kind,
    realTryOnsStarted: ledger.used,
    maxRealTryOns: ledger.max,
    remainingRealTryOns: ledger.remaining,
    credits,
  };
  return NextResponse.json(payload);
}

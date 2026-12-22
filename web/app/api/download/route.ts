import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Streams a finished try-on back to the browser as a file.
 *
 * A plain `<a download>` is ignored for cross-origin images, so the result would
 * open in a tab instead of saving. Proxying it lets us set
 * `Content-Disposition: attachment`, and the host check keeps this from becoming
 * an open proxy.
 */
export async function GET(request: Request) {
  const target = new URL(request.url).searchParams.get("url");
  if (!target) {
    return NextResponse.json({ error: "Missing `url`." }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return NextResponse.json({ error: "Not a valid URL." }, { status: 400 });
  }

  if (parsed.protocol !== "https:" || !/(^|\.)fabricvton\.com$/.test(parsed.hostname)) {
    return NextResponse.json(
      { error: "Only try-on result images can be downloaded." },
      { status: 400 },
    );
  }

  const upstream = await fetch(parsed, { cache: "no-store" }).catch(() => null);
  if (!upstream || !upstream.ok || !upstream.body) {
    return NextResponse.json({ error: "The result image is no longer available." }, { status: 502 });
  }

  return new NextResponse(upstream.body, {
    headers: {
      "Content-Type": upstream.headers.get("content-type") ?? "image/png",
      "Content-Disposition": 'attachment; filename="styleshift-tryon.png"',
      "Cache-Control": "no-store",
    },
  });
}

"use client";

import { useEffect, useState } from "react";

interface ResultViewProps {
  resultUrl: string;
  title: string;
  mode: "real" | "mock";
  cached: boolean;
}

function slug(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tryon";
}

/**
 * Cross-origin `download` is ignored by browsers, so a real result is routed
 * through our own endpoint to force a save. The mock engine returns an inline
 * data URL, which saves directly.
 */
function downloadHref(resultUrl: string): string {
  return resultUrl.startsWith("data:")
    ? resultUrl
    : `/api/download?url=${encodeURIComponent(resultUrl)}`;
}

export default function ResultView({ resultUrl, title, mode, cached }: ResultViewProps) {
  const [zoomed, setZoomed] = useState(false);
  const filename = `styleshift-${slug(title)}.png`;

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setZoomed(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zoomed]);

  const alt = `Try-on result: you wearing ${title}`;

  return (
    <div className="result">
      <button
        type="button"
        className="result-open"
        onClick={() => setZoomed(true)}
        title="Click to enlarge"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={resultUrl} alt={alt} />
        <span className="result-hint">Click to enlarge</span>
      </button>

      <div className="result-actions">
        <a className="btn btn-sm" href={downloadHref(resultUrl)} download={filename}>
          Download
        </a>
        <button type="button" className="btn btn-sm" onClick={() => setZoomed(true)}>
          Enlarge
        </button>
      </div>

      <p className="ai-label">
        AI-generated try-on of &ldquo;{title}&rdquo; (
        {mode === "mock" ? "mock engine — not AI" : "Clothsy AI"}). This is an
        approximation, not a photograph.
        {cached ? " Served from cache — no credit spent." : ""}
      </p>

      {zoomed && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomed(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={resultUrl} alt={alt} />
          <div className="lightbox-bar" onClick={(event) => event.stopPropagation()}>
            <a className="btn btn-sm" href={downloadHref(resultUrl)} download={filename}>
              Download
            </a>
            <button type="button" className="btn btn-sm" onClick={() => setZoomed(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

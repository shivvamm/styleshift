"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import PiecePicker from "./PiecePicker";
import ResultView from "./ResultView";
import Uploader from "./Uploader";
import type { ExtractionResult, Piece, ProviderStatus, Slot } from "@/lib/types";

const POLL_INTERVAL_MS = 2500;
const POLL_TIMEOUT_MS = 150_000;

/**
 * Dressing order for a multi-piece try-on. The API takes one garment per call,
 * so "top and bottom" is a chain: each finished result is fed back in as the
 * person for the next garment. A jacket is applied last so it lands on top.
 */
const SLOT_ORDER: Slot[] = ["top", "dress", "bottom", "outerwear", "shoes", "accessory"];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof data.error === "string" ? data.error : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return data;
}

type LookItem = {
  id: string;
  file: File;
  url: string;
  status: "queued" | "extracting" | "done" | "error";
  error?: string;
  qualityPassed?: boolean;
  qualityReasons?: string[];
  qualityScore?: number;
};

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function pieceId(piece: Piece): string {
  return piece.id ?? `${piece.sourceId ?? "src"}:${piece.label}`;
}

export default function TryOnStudio() {
  const [status, setStatus] = useState<ProviderStatus | null>(null);

  const [personFile, setPersonFile] = useState<File | null>(null);
  const [personUrl, setPersonUrl] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);

  const [looks, setLooks] = useState<LookItem[]>([]);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tryAnyway, setTryAnyway] = useState(false);

  const [busy, setBusy] = useState<"extracting" | "tryon" | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultCached, setResultCached] = useState(false);

  const looksRef = useRef<LookItem[]>([]);
  useEffect(() => {
    looksRef.current = looks;
  }, [looks]);

  useEffect(() => {
    fetch("/api/status")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => data && setStatus(data as ProviderStatus))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!personFile) {
      setPersonUrl(null);
      return;
    }
    const url = URL.createObjectURL(personFile);
    setPersonUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [personFile]);

  // Clean up object URLs when looks are removed/unmounted.
  useEffect(() => {
    return () => {
      for (const look of looksRef.current) URL.revokeObjectURL(look.url);
    };
  }, []);

  /** Selected pieces in the order they will be applied. */
  const orderedSelection = useMemo<Piece[]>(() => {
    const rank = (piece: Piece) => {
      const index = SLOT_ORDER.indexOf(piece.slot);
      return index === -1 ? SLOT_ORDER.length : index;
    };
    return pieces
      .filter((piece) => selectedIds.includes(pieceId(piece)))
      .sort((a, b) => rank(a) - rank(b));
  }, [pieces, selectedIds]);

  const hasQualityIssue = useMemo(
    () => looks.some((look) => look.status === "done" && look.qualityPassed === false),
    [looks],
  );
  const qualityBlocked = hasQualityIssue && !tryAnyway;
  const pendingLooks = looks.filter((look) => look.status === "queued" || look.status === "error").length;
  const doneLooks = looks.filter((look) => look.status === "done").length;

  const handlePerson = useCallback((file: File) => {
    setError(null);
    setResultUrl(null);
    setPersonFile(file);
  }, []);

  const addLooks = useCallback((files: File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    setError(null);
    setResultUrl(null);
    setTryAnyway(false);
    setLooks((current) => [
      ...current,
      ...images.map((file) => ({
        id: uid("look"),
        file,
        url: URL.createObjectURL(file),
        status: "queued" as const,
      })),
    ]);
  }, []);

  const handleLook = useCallback(
    (file: File) => {
      addLooks([file]);
    },
    [addLooks],
  );

  const removeLook = useCallback((lookId: string) => {
    setLooks((current) => {
      const target = current.find((look) => look.id === lookId);
      if (target) URL.revokeObjectURL(target.url);
      return current.filter((look) => look.id !== lookId);
    });
    setPieces((current) => current.filter((piece) => piece.sourceId !== lookId));
    setSelectedIds((current) =>
      current.filter((id) => {
        // keep ids that don't belong to this look
        return !id.startsWith(`${lookId}:`);
      }),
    );
    setResultUrl(null);
  }, []);

  const clearLooks = useCallback(() => {
    setLooks((current) => {
      for (const look of current) URL.revokeObjectURL(look.url);
      return [];
    });
    setPieces([]);
    setSelectedIds([]);
    setTryAnyway(false);
    setResultUrl(null);
    setError(null);
  }, []);

  const togglePiece = useCallback((id: string) => {
    setError(null);
    setResultUrl(null);
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }, []);

  async function handleExtract() {
    const queue = looks.filter((look) => look.status === "queued" || look.status === "error");
    if (queue.length === 0) return;
    setError(null);
    setBusy("extracting");
    setResultUrl(null);

    try {
      for (let i = 0; i < queue.length; i += 1) {
        const look = queue[i];
        setProgress(`Extracting photo ${i + 1} of ${queue.length}…`);
        setLooks((current) =>
          current.map((item) => (item.id === look.id ? { ...item, status: "extracting", error: undefined } : item)),
        );

        try {
          const form = new FormData();
          form.append("look", look.file);
          const response = await fetch("/api/extract", { method: "POST", body: form });
          const data = (await response.json()) as ExtractionResult & { error?: string };
          if (!response.ok) throw new Error(data.error ?? "Extraction failed.");

          const sourceName = look.file.name || "Look";
          const extracted = (data.pieces ?? []).map((piece, index) => ({
            ...piece,
            id: `${look.id}:${piece.label}:${index}`,
            sourceId: look.id,
            sourceName,
          }));

          setPieces((current) => {
            // Replace any previous pieces from this look (retry case), then append.
            const without = current.filter((piece) => piece.sourceId !== look.id);
            return [...without, ...extracted];
          });

          setLooks((current) =>
            current.map((item) =>
              item.id === look.id
                ? {
                    ...item,
                    status: "done",
                    qualityPassed: data.quality?.passed,
                    qualityReasons: data.quality?.reasons ?? [],
                    qualityScore: data.quality?.score,
                  }
                : item,
            ),
          );

          // Auto-select the primary piece from this look when the user hasn't selected from it yet.
          const primaryLabel = data.primaryLabel ?? data.pieces[0]?.label ?? null;
          const primary = extracted.find((piece) => piece.label === primaryLabel) ?? extracted[0];
          if (primary) {
            const primaryId = pieceId(primary);
            setSelectedIds((current) => (current.some((id) => id.startsWith(`${look.id}:`)) ? current : [...current, primaryId]));
          }
        } catch (caught) {
          const message = (caught as Error).message;
          setLooks((current) =>
            current.map((item) => (item.id === look.id ? { ...item, status: "error", error: message } : item)),
          );
          setError(message);
        }
      }
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  async function handleTryOn() {
    if (!personFile || !consent || orderedSelection.length === 0) return;
    setError(null);
    setResultUrl(null);
    setResultCached(false);
    setBusy("tryon");

    try {
      // The first garment is worn by the user's own photo; every later garment
      // is worn by the previous step's result, which is what makes a combined
      // top+bottom possible with a one-garment API.
      let person: { file: File } | { url: string } = { file: personFile };
      let finalUrl = "";
      let usedCache = false;

      for (let index = 0; index < orderedSelection.length; index += 1) {
        const piece = orderedSelection[index];
        const label =
          orderedSelection.length > 1
            ? `${piece.display} (${index + 1} of ${orderedSelection.length})`
            : piece.display;
        setProgress(`Applying ${label}…`);

        const form = new FormData();
        if ("file" in person) form.append("person", person.file);
        else form.append("personUrl", person.url);
        form.append("garmentPng", piece.garmentPng);
        form.append("title", piece.title);
        form.append("consent", "true");

        const started = await readJson(await fetch("/api/tryon", { method: "POST", body: form }));
        if (started.cached === true) usedCache = true;

        let url = typeof started.resultUrl === "string" ? started.resultUrl : null;
        if (!url) {
          const id = String(started.id ?? "");
          if (!id) throw new Error("The try-on could not be started.");

          const deadline = Date.now() + POLL_TIMEOUT_MS;
          while (Date.now() < deadline) {
            await sleep(POLL_INTERVAL_MS);
            setProgress(`Generating ${label}…`);
            const state = await readJson(await fetch(`/api/tryon/${id}`, { cache: "no-store" }));
            const stateStatus = String(state.status ?? "");
            if (stateStatus === "success" && typeof state.resultUrl === "string") {
              url = state.resultUrl;
              break;
            }
            if (stateStatus === "failed") {
              throw new Error(
                typeof state.message === "string" ? state.message : "The try-on did not finish.",
              );
            }
          }
          if (!url) throw new Error("The try-on is taking longer than expected. Please try again.");
        }

        finalUrl = url;
        person = { url };
      }

      setResultUrl(finalUrl);
      setResultCached(usedCache);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const resultTitle = orderedSelection.map((piece) => piece.title).join(" + ");
  const count = orderedSelection.length;
  const hasLooks = looks.length > 0;

  const hint = !personFile
    ? "Add your photo first."
    : !consent
      ? "Tick the consent box to continue."
      : !hasLooks
        ? "Add one or more look photos."
        : pieces.length === 0
          ? pendingLooks > 0
            ? "Extract pieces from the look photos."
            : "No pieces detected yet."
          : count === 0
            ? "Pick at least one piece."
            : qualityBlocked
              ? "Confirm “Try anyway” or use a different look."
              : status?.mode === "real"
                ? `Uses ${count} credit${count === 1 ? "" : "s"}.`
                : "";

  return (
    <div className="studio">
      <div className="statusbar">
        {status && (
          <span className={`badge ${status.mode === "real" ? "badge-real" : "badge-mock"}`}>
            {status.mode === "real" ? "Live API" : "Mock engine"}
          </span>
        )}
        <span className="hint">
          {status?.mode === "mock"
            ? "Mock engine — nowhere near a credit."
            : status
              ? `Real try-ons: ${status.realTryOnsStarted} / ${status.maxRealTryOns}.${
                  status.credits !== null ? ` Credits left: ${status.credits}.` : ""
                }`
              : ""}
        </span>
        <span className="hint privacy">
          Looks are discarded after extraction &middot; your photo is never stored &middot;
          results are AI approximations
        </span>
      </div>

      <div className="workspace">
        <section className="col">
          <div className="col-head">
            <h2>1 &middot; Your photo</h2>
            <p className="hint">One clear, full-length shot facing the camera.</p>
          </div>
          <div className="col-body">
            <Uploader
              label="Add your photo"
              hint="Full-length, front-facing, good light."
              previewUrl={personUrl}
              onSelect={handlePerson}
              onClear={() => {
                setPersonFile(null);
                setResultUrl(null);
              }}
              disabled={busy !== null}
            />
            <label className="consent">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                I am 18 or older and I agree to this photo being processed to create a try-on
                image.
              </span>
            </label>
          </div>
        </section>

        <section className="col">
          <div className="col-head">
            <h2>2 &middot; The looks</h2>
            <p className="hint">
              Add multiple photos. We extract clothing pieces from each, and you pick which to try.
            </p>
          </div>
          <div className="col-body">
            <Uploader
              label="Add look photos"
              hint="Outfit photos from a shop, Pinterest or screenshots."
              previewUrl={null}
              onSelect={handleLook}
              onSelectFiles={addLooks}
              onClear={() => undefined}
              pasteTarget
              multiple
              disabled={busy !== null}
            />

            {looks.length > 0 && (
              <div className="looks">
                <div className="looks-head">
                  <span className="hint" style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
                    {looks.length} photo{looks.length === 1 ? "" : "s"} &middot; {doneLooks} extracted
                  </span>
                  <button type="button" className="btn btn-sm" onClick={clearLooks} disabled={busy !== null}>
                    Clear all
                  </button>
                </div>
                <div className="look-grid">
                  {looks.map((look) => (
                    <div key={look.id} className={`look-card look-${look.status}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={look.url} alt={look.file.name || "Look photo"} />
                      <div className="look-meta">
                        <span className="look-name" title={look.file.name}>
                          {look.file.name || "Look"}
                        </span>
                        <span className="look-status">
                          {look.status === "queued" && "Queued"}
                          {look.status === "extracting" && "Extracting…"}
                          {look.status === "done" && (look.qualityPassed ? "Ready" : "Quality issue")}
                          {look.status === "error" && "Error"}
                        </span>
                      </div>
                      {look.status === "error" && look.error && <p className="look-error">{look.error}</p>}
                      {look.status === "done" && look.qualityPassed === false && (
                        <p className="look-error">
                          Low quality{look.qualityScore !== undefined ? ` (${look.qualityScore.toFixed(2)})` : ""}.
                          {look.qualityReasons?.[0] ? ` ${look.qualityReasons[0]}` : ""}
                        </p>
                      )}
                      <button
                        type="button"
                        className="look-remove"
                        onClick={() => removeLook(look.id)}
                        disabled={busy !== null}
                        aria-label={`Remove ${look.file.name || "look"}`}
                        title="Remove"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleExtract}
                disabled={pendingLooks === 0 || busy !== null}
              >
                {busy === "extracting" && <span className="spinner" />}
                {busy === "extracting"
                  ? "Extracting…"
                  : pendingLooks > 0 && pieces.length > 0
                    ? `Extract ${pendingLooks} more`
                    : "Extract the clothes"}
              </button>
              {busy === "extracting" && progress && <span className="hint">{progress}</span>}
            </div>

            {pieces.length > 0 && (
              <>
                {hasQualityIssue && (
                  <div className={`banner ${tryAnyway ? "banner-warn" : "banner-danger"}`}>
                    <div>
                      <strong>Some looks are hard to extract well.</strong>
                      <p style={{ margin: "4px 0 0" }}>
                        You can still try on, but results may be less accurate for those photos.
                      </p>
                      {!tryAnyway && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ marginTop: 8 }}
                          onClick={() => setTryAnyway(true)}
                        >
                          Try anyway
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <p className="hint" style={{ margin: 0, fontSize: 12, color: "var(--muted)" }}>
                  Pick pieces from any photo (tops, bottoms, etc.). Applied top to bottom.
                </p>
                <PiecePicker
                  pieces={pieces}
                  selected={orderedSelection.map((piece) => pieceId(piece))}
                  onToggle={togglePiece}
                  showSource={looks.length > 1}
                />
              </>
            )}
          </div>
        </section>

        <section className="col">
          <div className="col-head">
            <h2>3 &middot; Your try-on</h2>
            <p className="hint">
              {count > 0
                ? orderedSelection.map((piece) => piece.display).join(" + ")
                : "Your result appears here."}
            </p>
          </div>
          <div className={`col-body${resultUrl ? "" : " center"}`}>
            {resultUrl && status ? (
              <ResultView
                resultUrl={resultUrl}
                title={resultTitle}
                mode={status.mode}
                cached={resultCached}
              />
            ) : (
              <p className="result-empty">
                {busy === "tryon"
                  ? (progress ?? "Working…")
                  : "Add your photo, pick the clothes you want, then hit Try it on."}
              </p>
            )}
          </div>
        </section>
      </div>

      {error && (
        <div className="banner banner-danger">
          <span>{error}</span>
        </div>
      )}

      <div className="actionbar">
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleTryOn}
          disabled={!personFile || !consent || count === 0 || busy !== null || qualityBlocked}
        >
          {busy === "tryon" && <span className="spinner" />}
          {busy === "tryon"
            ? "Working…"
            : count > 1
              ? `Try it on (${count} pieces)`
              : "Try it on"}
        </button>
        {busy === "tryon" && progress ? (
          <span className="row" style={{ margin: 0 }}>
            <span className="spinner dark" />
            <span className="hint">{progress}</span>
          </span>
        ) : (
          <span className="hint">
            {hint}
            {count > 1 ? " Each piece is a separate try-on." : ""}
          </span>
        )}
      </div>
    </div>
  );
}

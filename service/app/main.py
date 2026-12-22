"""FastAPI surface for garment extraction.

Only two routes: a health check and `/extract`. The Next.js server is the only
caller — the browser never talks to this service directly.
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse

from .segmentation import analyse

logger = logging.getLogger("styleshift.segmentation")
logging.basicConfig(level=logging.INFO)

app = FastAPI(title="StyleShift segmentation", version="0.1.0")

MAX_BYTES = 8 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/jpg"}


@app.get("/health")
def health() -> dict:
    from .segmentation import SEGMENTER

    return {
        "ok": True,
        "modelReady": SEGMENTER.ready,
        "modelError": SEGMENTER.error,
    }


@app.post("/extract")
async def extract(
    image: UploadFile = File(...),
    min_quality: float = Form(0.45),
) -> JSONResponse:
    if image.content_type and image.content_type.lower() not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Send a JPEG or PNG image.")

    raw = await image.read()
    if not raw:
        raise HTTPException(status_code=400, detail="The uploaded image was empty.")
    if len(raw) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 8 MB.")

    try:
        result = analyse(raw)
    except RuntimeError as exc:  # model not installed / could not load
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001 - surface a useful message
        logger.exception("extraction failed")
        raise HTTPException(status_code=422, detail=f"Could not process the image: {exc}") from exc

    quality = result.get("quality", {})
    if isinstance(quality, dict) and quality.get("score", 0.0) < min_quality:
        quality["passed"] = False
    return JSONResponse(result)

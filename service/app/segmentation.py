"""Garment extraction: SegFormer clothes parsing -> per-piece cutouts.

One model call gives us an 18-class label map (see labels.py). From it we:
  1. score the look image (quality.py) using the main garment mask,
  2. turn each garment class into a cutout with a transparent background,
  3. return only clothing pixels — face, skin, hair and background are dropped
     here and never travel any further.
"""

from __future__ import annotations

import base64
import io
import os
from typing import Optional

import numpy as np
from PIL import Image, ImageOps

from . import quality
from .labels import (
    ATR_LABELS,
    GARMENT_SLOTS,
    PRIMARY_PRIORITY,
    atr_index_to_label,
)

MODEL_ID = os.environ.get("SEGMENTATION_MODEL", "mattmdjaga/segformer_b2_clothes")

# Cap the work: large phone photos are slow and burn CPU for no quality gain.
MAX_INPUT_DIM = 1600
MAX_PIECES = 3
PREVIEW_DIM = 384          # RGBA cutout for the UI
GARMENT_DIM = 896          # neutral-background image we POST to Clothsy

_NEUTRAL_BG = (245, 245, 245)


# --------------------------------------------------------------------------- #
# Model
# --------------------------------------------------------------------------- #
class Segmenter:
    """Lazily loads SegFormer so the process can start (and serve /health) fast."""

    def __init__(self) -> None:
        self._processor = None
        self._model = None
        self._error: Optional[str] = None

    @property
    def ready(self) -> bool:
        return self._model is not None

    @property
    def error(self) -> Optional[str]:
        return self._error

    def load(self) -> None:
        if self._model is not None or self._error is not None:
            return
        try:
            import torch  # noqa: F401
            from transformers import (
                SegformerForSemanticSegmentation,
                SegformerImageProcessor,
            )
        except Exception as exc:  # pragma: no cover - environment dependent
            self._error = (
                "PyTorch/transformers are not installed. Run on Python 3.12 "
                f"(see service/requirements.txt). Import error: {exc}"
            )
            return
        try:
            self._processor = SegformerImageProcessor.from_pretrained(MODEL_ID)
            self._model = SegformerForSemanticSegmentation.from_pretrained(MODEL_ID)
            self._model.eval()
        except Exception as exc:  # pragma: no cover - network dependent
            self._error = f"Could not load {MODEL_ID}: {exc}"

    def predict(self, image: Image.Image) -> np.ndarray:
        """Return a full-resolution uint8 map of ATR class indices."""
        import torch
        import torch.nn.functional as F

        assert self._model is not None and self._processor is not None
        inputs = self._processor(images=image, return_tensors="pt")
        with torch.no_grad():
            logits = self._model(**inputs).logits  # (1, C, h/4, w/4)
        upsampled = F.interpolate(
            logits, size=(image.height, image.width), mode="bilinear", align_corners=False
        )
        return upsampled.argmax(dim=1)[0].to(torch.uint8).cpu().numpy()


SEGMENTER = Segmenter()


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def prepare_image(raw: bytes) -> tuple[Image.Image, Image.Image]:
    """Decode, honour EXIF orientation, downscale. Returns (rgb, grayscale)."""
    image = Image.open(io.BytesIO(raw))
    image = ImageOps.exif_transpose(image).convert("RGB")
    if max(image.size) > MAX_INPUT_DIM:
        image.thumbnail((MAX_INPUT_DIM, MAX_INPUT_DIM), Image.LANCZOS)
    gray = np.asarray(
        image.convert("L").resize(
            (max(1, image.width // 3), max(1, image.height // 3)), Image.BILINEAR
        ),
        dtype=np.float32,
    )
    return image, gray


def _png_base64(image: Image.Image) -> str:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _bbox(mask: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.where(mask)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def _cutout_rgba(image: Image.Image, mask: np.ndarray, max_dim: int) -> Image.Image:
    """The garment on a transparent background, cropped to its bounding box."""
    rgb = np.asarray(image)
    alpha = mask.astype(np.uint8) * 255
    rgba = np.dstack([rgb, alpha])
    x0, y0, x1, y1 = _bbox(mask)
    cut = Image.fromarray(rgba[y0:y1, x0:x1], mode="RGBA")
    cut.thumbnail((max_dim, max_dim), Image.LANCZOS)
    return cut


def _garment_on_neutral(image: Image.Image, mask: np.ndarray, max_dim: int) -> Image.Image:
    """Flatten the cutout onto a neutral background.

    The docs say to send a *product photo*, and a transparent PNG is not one.
    A flat, light background gives the try-on engine a cleaner signal.
    """
    cut = _cutout_rgba(image, mask, max_dim)
    canvas = Image.new("RGB", cut.size, _NEUTRAL_BG)
    canvas.paste(cut, mask=cut.split()[3])
    return canvas


# --------------------------------------------------------------------------- #
# Main entry point
# --------------------------------------------------------------------------- #
def analyse(raw: bytes) -> dict:
    """Segment a look image and return pieces + a quality verdict."""
    if os.environ.get("SEGMENTATION_MOCK") == "1":
        return _mock_analyse(raw)

    SEGMENTER.load()
    if not SEGMENTER.ready:
        raise RuntimeError(SEGMENTER.error or "segmentation model unavailable")

    image, gray = prepare_image(raw)
    classes = SEGMENTER.predict(image)

    # Count pixels per garment class and keep the ones worth cutting out.
    counts: list[tuple[str, int]] = []
    for index, name in enumerate(ATR_LABELS):
        if name not in GARMENT_SLOTS:
            continue
        pixel_count = int((classes == index).sum())
        if pixel_count > 0:
            counts.append((name, pixel_count))

    total_px = max(1, classes.size)
    counts.sort(key=lambda item: item[1], reverse=True)

    # Deduplicate: left-shoe/right-shoe are one piece, as are other pairs.
    seen_slots: set[str] = set()
    candidates: list[tuple[str, int]] = []
    for name, pixel_count in counts:
        key = GARMENT_SLOTS[name]["slot"] + ":" + GARMENT_SLOTS[name]["display"]
        if key in seen_slots:
            continue
        seen_slots.add(key)
        candidates.append((name, pixel_count))
        if len(candidates) >= MAX_PIECES:
            break

    if not candidates:
        return {
            "ok": False,
            "message": "No wearable garment was detected in this photo.",
            "quality": {"score": 0.0, "passed": False, "reasons": ["No garment found."]},
            "pieces": [],
            "primaryLabel": None,
            "imageWidth": image.width,
            "imageHeight": image.height,
        }

    # Quality is judged on the primary piece (see PRIMARY_PRIORITY).
    primary_name = _pick_primary([name for name, _ in candidates])
    primary_mask = classes == ATR_LABELS.index(primary_name)
    quality_result = quality.assess(gray, primary_mask)

    pieces = []
    for name, pixel_count in candidates:
        mask = classes == ATR_LABELS.index(name)
        slot = GARMENT_SLOTS[name]
        pieces.append(
            {
                "label": name,
                "slot": slot["slot"],
                "display": slot["display"],
                "title": slot["title"],
                "coverage": round(pixel_count / total_px, 4),
                "bbox": list(_bbox(mask)),
                "previewPng": _png_base64(_cutout_rgba(image, mask, PREVIEW_DIM)),
                "garmentPng": _png_base64(_garment_on_neutral(image, mask, GARMENT_DIM)),
            }
        )

    return {
        "ok": True,
        "quality": quality_result,
        "pieces": pieces,
        "primaryLabel": primary_name,
        "imageWidth": image.width,
        "imageHeight": image.height,
    }


def _pick_primary(labels: list[str]) -> str:
    for preferred in PRIMARY_PRIORITY:
        if preferred in labels:
            return preferred
    return labels[0]


def _mock_analyse(raw: bytes) -> dict:
    """SEGMENTATION_MOCK=1: skip the model, return the middle of the photo.

    Lets the whole pipeline (including the Next.js UI) be developed before the
    ~1 GB of PyTorch/SegFormer weights are installed. Clearly not real parsing.
    """
    image, gray = prepare_image(raw)
    mask = np.zeros((image.height, image.width), dtype=bool)
    y0, y1 = int(image.height * 0.25), int(image.height * 0.75)
    x0, x1 = int(image.width * 0.25), int(image.width * 0.75)
    mask[y0:y1, x0:x1] = True

    return {
        "ok": True,
        "mock": True,
        "quality": {
            "score": 1.0,
            "passed": True,
            "reasons": [],
            "metrics": {"note": "SEGMENTATION_MOCK=1"},
        },
        "pieces": [
            {
                "label": "upper-clothes",
                "slot": "top",
                "display": "Top (mock)",
                "title": "Top",
                "coverage": 0.25,
                "bbox": [x0, y0, x1, y1],
                "previewPng": _png_base64(_cutout_rgba(image, mask, PREVIEW_DIM)),
                "garmentPng": _png_base64(_garment_on_neutral(image, mask, GARMENT_DIM)),
            }
        ],
        "primaryLabel": "upper-clothes",
        "imageWidth": image.width,
        "imageHeight": image.height,
    }

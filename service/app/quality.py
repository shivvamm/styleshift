"""Cheap, dependency-light quality gate for the LOOK image.

This runs *before* we ever spend a Clothsy credit. Garments cut from worn photos
fail when the photo is blurry, the garment is cropped at the frame edge, or it is
mostly hidden behind hair/arms/bags — so we measure exactly those and warn.

Metrics (all from the garment mask + a grayscale copy of the look):
  sharpness  — variance of the Laplacian; low means blurry.
  coverage   — how much of the frame the garment occupies; too small = hidden.
  framing    — share of garment pixels touching the outer frame; high = cropped.
  solidity   — coverage / bounding-box area; low = stringy/fragmented (occluded).
"""

from __future__ import annotations

import numpy as np

BLUR_LOW = 20.0          # Laplacian variance at/below this reads as blurry
BLUR_HIGH = 200.0        # at/above this reads as crisp
COVERAGE_FAIL_LOW = 0.02
COVERAGE_GOOD_MIN = 0.05
COVERAGE_GOOD_MAX = 0.60
BORDER_GOOD = 0.15
BORDER_BAD = 0.40
SOLIDITY_GOOD = 0.55
SOLIDITY_BAD = 0.25

# Weights for the combined score.
WEIGHTS = {"sharpness": 0.30, "coverage": 0.30, "framing": 0.20, "solidity": 0.20}


def _clip01(x: float) -> float:
    return float(min(1.0, max(0.0, x)))


def laplacian_variance(gray: np.ndarray) -> float:
    """Variance of the Laplacian of a float32 grayscale image in 0..255."""
    from numpy.lib.stride_tricks import sliding_window_view

    kernel = np.array([[0, 1, 0], [1, -4, 1], [0, 1, 0]], dtype=np.float32)
    windows = sliding_window_view(gray, (3, 3))
    laplacian = (windows * kernel).sum(axis=(-1, -2))
    return float(laplacian.var())


def _score_sharpness(lap_var: float) -> float:
    return _clip01((lap_var - BLUR_LOW) / (BLUR_HIGH - BLUR_LOW))


def _score_coverage(coverage: float) -> float:
    if coverage <= COVERAGE_FAIL_LOW:
        return 0.0
    if coverage < COVERAGE_GOOD_MIN:
        return _clip01((coverage - COVERAGE_FAIL_LOW) / (COVERAGE_GOOD_MIN - COVERAGE_FAIL_LOW))
    if coverage <= COVERAGE_GOOD_MAX:
        return 1.0
    # Larger than expected usually means it swallowed neighbouring pixels.
    return _clip01(1.0 - (coverage - COVERAGE_GOOD_MAX) / (0.95 - COVERAGE_GOOD_MAX))


def _score_framing(border_ratio: float) -> float:
    return _clip01(1.0 - (border_ratio - BORDER_GOOD) / (BORDER_BAD - BORDER_GOOD))


def _score_solidity(solidity: float) -> float:
    return _clip01((solidity - SOLIDITY_BAD) / (SOLIDITY_GOOD - SOLIDITY_BAD))


def assess(gray: np.ndarray, garment_mask: np.ndarray) -> dict:
    """Return {score, passed, reasons[], metrics{}} for one garment mask."""
    mask = garment_mask.astype(bool)
    total = mask.size
    coverage = float(mask.sum()) / total if total else 0.0

    ys, xs = np.where(mask)
    if ys.size == 0:
        return {
            "score": 0.0,
            "passed": False,
            "reasons": ["No garment pixels were found in this image."],
            "metrics": {"coverage": 0.0},
        }

    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    bbox_area = max(1, (y1 - y0) * (x1 - x0))
    solidity = float(mask.sum()) / bbox_area

    h, w = mask.shape
    band = max(3, int(round(0.02 * min(h, w))))
    border = np.zeros_like(mask)
    border[:band, :] = True
    border[-band:, :] = True
    border[:, :band] = True
    border[:, -band:] = True
    border_px = float((mask & border).sum())
    border_ratio = border_px / max(1.0, float(mask.sum()))

    lap_var = laplacian_variance(gray)
    sharpness = _score_sharpness(lap_var)
    cov_score = _score_coverage(coverage)
    frame_score = _score_framing(border_ratio)
    solidity_score = _score_solidity(solidity)

    score = (
        WEIGHTS["sharpness"] * sharpness
        + WEIGHTS["coverage"] * cov_score
        + WEIGHTS["framing"] * frame_score
        + WEIGHTS["solidity"] * solidity_score
    )

    reasons: list[str] = []
    if sharpness < 0.35:
        reasons.append("This photo looks blurry — a sharper shot will transfer much better.")
    if coverage <= COVERAGE_FAIL_LOW:
        reasons.append("The garment is barely visible; most of it is hidden behind other things.")
    elif coverage > COVERAGE_GOOD_MAX:
        reasons.append("The garment region is unusually large; the cutout may include extra pixels.")
    if frame_score < 0.5:
        reasons.append("The garment is cropped at the edge of the photo, so its shape is incomplete.")
    if solidity_score < 0.5:
        reasons.append("The garment is partly occluded (hair, arms or a bag over it), so its outline is broken.")

    return {
        "score": round(float(score), 3),
        "passed": bool(score >= 0.45 and coverage > COVERAGE_FAIL_LOW),
        "reasons": reasons,
        "metrics": {
            "laplacianVariance": round(lap_var, 2),
            "coverage": round(coverage, 4),
            "borderRatio": round(border_ratio, 4),
            "solidity": round(solidity, 4),
            "sharpnessScore": round(sharpness, 3),
            "coverageScore": round(cov_score, 3),
            "framingScore": round(frame_score, 3),
            "solidityScore": round(solidity_score, 3),
        },
    }

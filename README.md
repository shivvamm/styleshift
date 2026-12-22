# StyleShift

StyleShift is an AI virtual try-on prototype that lets you try **clothes from inspiration photos on yourself** (not the model in the photo).

Upload your photo, add one or more look photos, extract wearable clothing pieces (tops, bottoms, dresses, shoes, accessories), then mix and match pieces across looks to generate a try-on result.

## Features

- **Person photo + consent gate** before try-on processing
- **Multi-look upload**: add multiple outfit/inspiration photos in one session
- **Garment extraction** from each look photo via a segmentation service
- **Piece picker** with cutout previews, slot labels, coverage %, and apply order
- **Mix & match across photos** (e.g., top from one look + bottom from another)
- **Chained multi-garment try-on** (one garment per provider call, applied in dressing order)
- **Quality checks** for extracted garments (blur/cropping/coverage/solidity warnings)
- **Mock mode by default** (no credits spent)
- **Real provider mode (Clothsy)** with local safety budget cap
- **Result caching + idempotency** to avoid paying twice for identical requests

## How It Works

1. **Upload your photo** (full-body, front-facing works best).
2. **Upload one or more look photos** (shop photos, screenshots, Pinterest images, etc.).
3. The web app sends each look to the **segmentation service** (`/extract`), which:
   - runs clothes parsing (SegFormer clothing segmentation),
   - extracts wearable garment regions,
   - returns transparent preview cutouts + neutral-background garment images,
   - returns a quality score/reasons.
4. You select one or more extracted pieces.
5. The web app calls the try-on provider **one garment at a time**:
   - first garment uses your uploaded person photo,
   - each next garment uses the previous try-on result as the new person image,
   - pieces are applied in order: `top/dress -> bottom -> outerwear -> shoes -> accessory`.
6. The UI polls until the final result is ready, then shows a downloadable result.

## Architecture

This repo has two local services:

- `web/` — Next.js (React + TypeScript) UI and API routes
- `service/` — FastAPI segmentation sidecar (garment extraction + quality scoring)

External integration:

- **Clothsy AI** (real try-on provider) via `clothsy-ai` SDK
- **Mock provider** for local development/testing without spending credits

## Project Structure

```text
.
├── web/                    # Next.js app (UI + API routes)
│   ├── app/                # Pages and API routes
│   ├── components/         # UI components (studio, uploader, picker, result view)
│   └── lib/                # Provider, cache, budget, env, types
├── service/                # FastAPI segmentation service
│   └── app/                # Segmentation, labels, quality scoring
├── .env.example            # Example environment config
├── docker-compose.yml      # One-command local setup (web + service)
└── README.md
```

## Tech Stack

- **Frontend:** Next.js 15, React 19, TypeScript
- **Web backend:** Next.js Route Handlers (Node runtime)
- **Segmentation:** FastAPI, Uvicorn, Pillow, NumPy, PyTorch, Transformers
- **Try-on provider:** Clothsy AI SDK (`clothsy-ai`) + local mock provider

## Prerequisites

- **Node.js** 18+ (Node 20+ recommended)
- **npm**
- **Python** 3.12 recommended for the segmentation service (matches project setup)
- (Optional) **Docker** if you want to run via `docker-compose`

> The real segmentation model (SegFormer) uses PyTorch/Transformers and may download model weights on first real run.

## Setup

### 1. Clone and configure environment

```bash
cp .env.example .env
```

Edit `.env` as needed (see [Environment Variables](#environment-variables)).

### 2. Install web dependencies

```bash
cd web
npm install
```

### 3. Install segmentation service dependencies

```bash
cd ../service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Environment Variables

The web app reads the repo-root `.env` (see `.env.example`).

| Variable | Default | Description |
|---|---:|---|
| `CLOTHSY_API_KEY` | *(empty)* | Clothsy API key (real mode). |
| `Clothsy_AI_API_key` | *(empty)* | Also accepted for compatibility with existing `.env` naming. |
| `CLOTHSY_MOCK` | `1` | `1` = mock try-on (no credits). `0` = real Clothsy API calls. |
| `CLOTHSY_MAX_REAL_TRYONS` | `5` | Local hard cap on real/billable try-ons started by this project. |
| `SEGMENTATION_SERVICE_URL` | `http://127.0.0.1:8000` | URL used by the web app to reach the segmentation service. |
| `SEGMENTATION_MOCK` | `0` | `1` = segmentation service returns a rough mock cutout (no model). |
| `DATA_DIR` | `.data` | Local data dir (cache + credit ledger), relative to `web/`. |

### Recommended modes

- **Safe local dev (no credits, no model):**
  - `CLOTHSY_MOCK=1`
  - run segmentation service with `SEGMENTATION_MOCK=1`
- **Real try-on test (spends credits):**
  - `CLOTHSY_MOCK=0`
  - valid Clothsy key set
  - increase `CLOTHSY_MAX_REAL_TRYONS` if needed

## Run Locally (Development)

Start the segmentation service and web app in separate terminals.

### Terminal 1: Segmentation service (FastAPI)

```bash
cd service
source .venv/bin/activate
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

For fast frontend development without loading the SegFormer model:

```bash
cd service
source .venv/bin/activate
SEGMENTATION_MOCK=1 uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### Terminal 2: Web app (Next.js)

```bash
cd web
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Open: [http://127.0.0.1:3000](http://127.0.0.1:3000)

## Run with Docker Compose

`docker-compose.yml` is included for a one-command start:

```bash
docker compose up --build
```

Notes:
- Web: `http://localhost:3000`
- Segmentation service: `http://localhost:8000`
- The segmentation model weights may be downloaded on first run (cached in a Docker volume).

## Usage

1. Add a **person photo** (full-body, front-facing, good lighting).
2. Check the consent box.
3. Add one or more **look photos**.
4. Click **Extract the clothes**.
5. Select one or more extracted pieces (from any look photo).
6. Click **Try it on**.
7. Preview/download the generated result.

### Tips for better results

- Use a clear, front-facing, full-body person photo
- Use look photos where garments are visible and not heavily occluded
- If extraction quality is poor, try a different source image
- For multi-piece outfits, try pieces one by one if a chained result fails

## API Routes (Web)

- `POST /api/extract` — forwards a look image to the segmentation service and returns extracted pieces + quality report
- `POST /api/tryon` — starts a try-on (uploads inputs, enforces consent/budget/cache/idempotency)
- `GET /api/tryon/:id` — polls try-on status/result
- `GET /api/status` — returns mode, local budget usage, and provider credit balance (when available)
- `GET /api/download?url=...` — proxies an allowed result image for download (`Content-Disposition: attachment`)

## Segmentation Service Endpoints

- `GET /health` — service health/model status
- `POST /extract` — extracts garment pieces from an uploaded look image

## Safety, Privacy, and Cost Controls

- **Mock by default**: real try-on calls are opt-in (`CLOTHSY_MOCK=0`)
- **Consent required** before try-on requests
- **Local budget cap** prevents accidental credit drain (`CLOTHSY_MAX_REAL_TRYONS`)
- **Result cache + idempotency** reduce duplicate work/charges for identical inputs
- **Safe URL chaining** only allows provider/mock result URLs for multi-step try-on
- **Look images** are forwarded for extraction and not persisted by the Next.js extract route
- **Local runtime data** (cache/ledger) is stored under `web/.data/`

> AI try-on outputs are approximations, not real photos.

## Troubleshooting

### "The garment-extraction service is unreachable..."
- Make sure the segmentation service is running on port `8000`
- Check: `curl http://127.0.0.1:8000/health`

### "The real try-on budget for this project is used up..."
- Increase `CLOTHSY_MAX_REAL_TRYONS` in `.env`
- Restart the web app so it reloads env/config

### Try-on fails with a provider message
- Retry once (transient failures can happen)
- Try garments one at a time to isolate the problematic piece
- Re-extract using a cleaner look image or use a clearer person photo
- Note: the provider may return credits for failed generations (message comes from provider)

### First extraction is slow
- The SegFormer model may be loading/downloading weights on first real run
- Use `SEGMENTATION_MOCK=1` for faster UI development

## Development Notes

- Web typecheck:

```bash
cd web
npm run typecheck
```

- Web lint:

```bash
cd web
npm run lint
```

## Limitations

- Segmentation quality depends on input photo quality (pose, occlusion, lighting, crop)
- Some categories (e.g., outerwear/jackets) are limited by the model label set
- Multi-piece try-on is sequential (one provider call per garment)
- This is a prototype, not a production-hardened system

## Future Improvements

- Better garment/category coverage and segmentation accuracy
- Manual mask editing/refinement tools
- Outfit history, favorites, and side-by-side comparisons
- Better fit/pose realism and result quality controls
- User accounts and shareable results

# CLIP Photo Search

A private, local app for searching photos with plain English:

> dog on a beach

Images and text are embedded with the same MobileCLIP model, normalized, and ranked by vector similarity. No tags, filenames, model training, cloud API, or account are required. Original photos stay in place; the app stores only local references, metadata, and embeddings.

## What is implemented

The repository now has two clients that share the same search idea:

- A Python desktop engine with a command-line interface and Streamlit gallery
- A TypeScript React Native app for iOS and Android in [`mobile`](mobile/)

Both currently use MobileCLIP2-S0. The desktop app uses PyTorch and SQLite exact search. The mobile app uses exported ONNX encoders, ONNX Runtime, Expo Media Library, and SQLite with `sqlite-vec` K-nearest-neighbor search. The bundled MobileCLIP checkpoint is suitable for research/internal validation, but its model terms must be resolved or the checkpoint replaced before a commercial product release.

Implemented capabilities include:

- Recursive desktop photo discovery and device photo-library access
- Incremental, resumable indexing with per-photo failure recovery
- Natural-language image search
- Persistent local vector storage
- Date and screenshot filters in natural language, such as `flight screenshots from 2025`
- Explicit desktop date, screenshot, and location-radius filters
- Optional desktop OCR for filename/text-aware reranking
- A labeled-query evaluator that reports recall@k and mean reciprocal rank
- Foreground indexing and best-effort background batches on mobile
- Opt-in foreground downloads for iCloud-only originals
- Opt-in on-device mobile OCR with filename/text-aware reranking
- A local FTS5 text index merged with CLIP candidates for exact codes and phrases
- Limited-library permission management and resumable background expiration handling
- Rolling background-run health diagnostics retained for the last 20 runs
- An Android least-privilege manifest and Play release-review checklist
- Shareable physical-device benchmarks for model, image, text, and vector-search timing
- Multi-device benchmark aggregation with privacy checks and configurable performance gates
- EAS development, preview, and production-format build profiles with model-asset verification
- A dynamically quantized text encoder with automatic accuracy and integrity validation
- Production app identity, icon, launch screen, version/build numbering, and export-compliance configuration
- Full-screen result previews, accessible controls, an in-app privacy explanation, and local-index deletion
- Automated development-release checks plus a strict publication gate for model-rights review
- Prepared App Store/Google Play copy, privacy answers, reviewer notes, and third-party notices

JPEG, PNG, WebP, TIFF, HEIF/HEIC, AVIF, GIF, and BMP extensions are discovered on desktop. Actual decoder support depends on the local Pillow installation; unsupported files are reported and skipped.

## Why TypeScript instead of Swift

The mobile client is React Native with Expo, so its app code, search flow, database layer, and UI are TypeScript. This aligns with the other React and TypeScript projects in the parent workspace and keeps one mobile codebase for iOS and Android.

An iOS build still needs macOS and Xcode, and the ONNX and SQLite libraries contain native code internally, but this project does not require writing the application in Swift. Because those native libraries are included, use an Expo development build rather than Expo Go.

## Desktop setup

Requirements:

- macOS, Linux, or Windows
- Python 3.11, 3.12, or 3.13
- About 1–2 GB of free space for packages and model weights
- Internet access on the first model download

An Apple Silicon Mac is the recommended development machine. CUDA and CPU are also supported by PyTorch.

```bash
cd clip-photo-search
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -e .
```

The first index or search command downloads the configured pretrained weights.

### Run the local gallery

```bash
clip-photo-search serve
```

Open the displayed local address, enter a photo-folder path, and select **Index or refresh**.

### Command-line usage

```bash
clip-photo-search index /path/to/photos
clip-photo-search search "dog on a beach" --limit 12
clip-photo-search search "receipt" --after 2025-01-01 --screenshots
clip-photo-search search "sunset" --near 30.5083,-97.6789 --radius-km 20
clip-photo-search stats
```

Natural-language filters can be mixed into the query:

```bash
clip-photo-search search "flight screenshots from 2025"
clip-photo-search search "birthday cake year:2024"
clip-photo-search search "red car after:2025-01-01"
```

Optional OCR requires both the project extra and a local Tesseract installation:

```bash
python -m pip install -e '.[ocr]'
clip-photo-search --ocr index /path/to/photos
```

The default index location is `~/.clip-photo-search/index.sqlite3`; downloaded weights are kept beside it in `models`. Configuration can also be set with:

- `CLIP_PHOTO_SEARCH_HOME`
- `CLIP_PHOTO_SEARCH_MODEL`
- `CLIP_PHOTO_SEARCH_PRETRAINED`
- `CLIP_PHOTO_SEARCH_DEVICE`
- `CLIP_PHOTO_SEARCH_BATCH_SIZE`
- `CLIP_PHOTO_SEARCH_OCR`

Changing the model or the metadata/OCR pipeline automatically causes affected images to be re-indexed.

### Retrieval evaluation

Copy [`evaluation.example.json`](evaluation.example.json), replace the example paths with labeled photos from your index, and run:

```bash
clip-photo-search evaluate evaluation.json --k 10 --output report.json
```

This reports recall@k and mean reciprocal rank, with per-query retrieved paths in the JSON report.

## Mobile setup

Requirements:

- Node.js 22.13 or newer and pnpm
- macOS with Xcode for iOS
- Android Studio and an Android SDK for Android
- A physical device or simulator with a custom Expo development build

First export the same MobileCLIP checkpoint into ONNX assets. The exporter dynamically quantizes the text encoder, validates it against the float32 model, checks both ONNX graphs, and records file hashes in the manifest. Generated model files are intentionally ignored by Git; the validated model pair is currently about 105 MB instead of 286 MB.

```bash
source .venv/bin/activate
python -m pip install -e '.[export]'
python scripts/export_mobile_assets.py
```

To troubleshoot a device that cannot load the compressed ONNX operators, export the larger float32 text model instead:

```bash
python scripts/export_mobile_assets.py --text-quantization none
```

Then install and build the mobile app:

```bash
cd mobile
pnpm install
pnpm prebuild
pnpm ios
```

For Android, use `pnpm android` instead of `pnpm ios`. Grant photo access, select **Index photos**, then search the resulting local library. On iOS, **Include iCloud originals** explicitly allows network downloads during a foreground refresh; background batches always skip cloud-only originals. Limited photo access can be expanded from the app.

**Read visible text** runs OCR locally using ML Kit on Android and Apple Vision on iOS. It is opt-in because it makes initial indexing slower. Changing the setting updates the index pipeline version, so the next refresh safely adds or removes stored OCR text. OCR support is native and requires rebuilding the development client after installing dependencies.

The OS decides when best-effort background indexing runs. Interrupted batches retain their checkpoint and retry safely. The diagnostics panel reports whether background execution is available and registered. Development builds expose **Test background**, while **Benchmark** measures the current device with a small local sample. Its JSON report can be shared for performance comparisons without including photos or embeddings.

### Cloud and physical-device builds

[`mobile/eas.json`](mobile/eas.json) defines development, internally distributed preview, and production-format profiles. EAS cloud builds provide the native Android and iOS toolchains, so they do not require a local Android SDK or full Xcode installation. Export and verify the model assets before starting a build:

```bash
cd mobile
pnpm verify:assets
npx eas-cli@latest init
npx eas-cli@latest build --platform android --profile preview
```

The first EAS initialization requires an Expo account and may add the remote project ID to the app configuration. The ignored ONNX assets are intentionally included in the EAS upload and checked against their validated manifest before dependency installation.

### Compare device reports

Save JSON reports shared by the app under `mobile/benchmark-reports`, then run:

```bash
pnpm benchmarks -- --output benchmark-summary.md benchmark-reports/*.json
```

The analyzer groups reports by device, applies [`benchmark-budgets.json`](mobile/benchmark-budgets.json), and rejects reports containing filenames, OCR text, local photo URIs, queries, or embeddings. The full overnight/OEM procedure is in the [`physical-device validation guide`](mobile/docs/DEVICE_VALIDATION.md).

Useful mobile checks:

```bash
pnpm typecheck
pnpm test
pnpm exec expo install --check
pnpm verify:assets
pnpm verify:release
```

`pnpm verify:publish` is the stricter pre-submission gate. It intentionally fails for the currently bundled research-only MobileCLIP checkpoint. Store copy, questionnaire answers, reviewer notes, and the remaining account-owned fields are collected in the [`store submission packet`](mobile/docs/STORE_SUBMISSION.md).

## Architecture

```text
Photo source ──> image encoder ──> normalized embedding ──> local SQLite/vector index
       │
       └────────> optional OCR ───────────────────────────> local FTS5 text index

Search text ───> text encoder ───> normalized query vector
                                             │
Vector + text candidates ────────────────────┴──> merged ranking ──> gallery
```

The desktop client ranks exact dot products. The mobile client uses `sqlite-vec` KNN search so the database can retrieve the closest vectors without loading the full index into JavaScript.

## Tests

Desktop tests use a fake embedder and do not download a model:

```bash
PYTHONPATH=src python -m unittest discover -s tests -v
```

Mobile checks run after `pnpm install`:

```bash
cd mobile
pnpm typecheck
pnpm test
```

## Before public distribution

1. Replace the research-only MobileCLIP checkpoint with weights licensed for the intended product, or obtain separate rights, follow the [`model replacement contract`](mobile/docs/MODEL_REPLACEMENT.md), then pass `pnpm verify:publish`.
2. Run the sustained benchmark and background protocol on physical iOS hardware.
3. Run the same protocol across the representative Android/OEM matrix, including battery-restricted behavior.
4. Create the developer/store accounts, confirm the permanent application identifiers, initialize signing, and publish the required privacy/support URLs and final screenshots.
5. Complete Google Play's broad photo-access declaration and reviewer approval before public Android distribution; use the [`Android release checklist`](mobile/docs/ANDROID_RELEASE.md).

## Privacy and model terms

Inference and indexing stay local. The app does not upload photos or embeddings. The mobile privacy behavior is documented in [`mobile/docs/PRIVACY.md`](mobile/docs/PRIVACY.md), and the dependency/model review is in [`mobile/docs/THIRD_PARTY_NOTICES.md`](mobile/docs/THIRD_PARTY_NOTICES.md). Apple's MobileCLIP model terms restrict the current checkpoint to research purposes; converting it to ONNX does not make it commercially cleared.

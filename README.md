# CLIP Photo Search

Search a local photo library with queries like `dog on a beach` or `flight screenshots from 2025`. The Python desktop app indexes a folder. The React Native app indexes the photos authorized through iOS or Android.

## How it works

Both clients use MobileCLIP2-S0 to put photos and queries in the same vector space. The desktop app uses PyTorch to embed images and text, stores embeddings in SQLite, and scores normalized vectors with exact dot products. The mobile app runs exported ONNX encoders on the device and queries a SQLite index with `sqlite-vec`. Optional OCR adds a text signal for searches such as receipts or confirmation codes. Incremental indexing can resume after interruption and leaves the original photos in place.

## Run the desktop app

Use Python 3.11–3.13. The model weights are downloaded on first use.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e .
clip-photo-search index /path/to/photos
clip-photo-search search "dog on a beach" --limit 12
```

Run `clip-photo-search serve` for the local Streamlit gallery. The index is stored at `~/.clip-photo-search/index.sqlite3`. To measure retrieval on your own library, label a few queries using [the example evaluation file](evaluation.example.json) and run `clip-photo-search evaluate evaluation.json --k 10`.

## Build the mobile app

The ONNX files are generated locally. With the Python environment active, export them and build the Expo development client.

```bash
python -m pip install -e '.[export]'
python scripts/export_mobile_assets.py
cd mobile
pnpm install
pnpm prebuild
pnpm ios
```

Use Xcode for iOS or an Android SDK and `pnpm android` for Android. The native ONNX and SQLite modules require a development build. See the [model asset notes](mobile/assets/models/README.md) and [device validation guide](mobile/docs/DEVICE_VALIDATION.md). The supplied checkpoint has research-use terms. See [third-party notices](mobile/docs/THIRD_PARTY_NOTICES.md) and [model replacement](mobile/docs/MODEL_REPLACEMENT.md) before distribution.

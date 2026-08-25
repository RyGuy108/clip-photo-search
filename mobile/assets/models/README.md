# Generated model assets

Run `python scripts/export_mobile_assets.py` from the repository root to create:

- `image_encoder.onnx`
- `text_encoder.onnx`
- `tokenizer.json`
- `manifest.json`

The generated files are intentionally ignored by Git. Review the model terms before distributing them in an app bundle.

By default, the exporter applies dynamic uint8 quantization to the text encoder, validates its output against the float32 graph, checks both ONNX models, and records sizes and SHA-256 hashes in `manifest.json`. Use `--text-quantization none` only as a compatibility fallback.

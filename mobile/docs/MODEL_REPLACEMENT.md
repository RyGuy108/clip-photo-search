# Replacing the embedding model

The app keeps model loading behind two ONNX files plus a manifest/tokenizer contract. This makes it possible to replace the current research-only MobileCLIP checkpoint without rewriting the photo index, ranking, or UI layers.

## Rights review first

Confirm the terms for the exact pretrained weights, not only the source-code repository. Record the result in `assets/models/manifest.json`:

```json
{
  "modelLicense": {
    "name": "License name",
    "url": "https://authoritative.example/license",
    "commercialUse": true
  }
}
```

Set `commercialUse` to `true` only after reviewing the intended distribution against the model terms. `pnpm verify:publish` rejects missing, incomplete, or non-commercial license metadata. This flag documents a human rights review; it is not legal advice and does not grant rights.

## Runtime contract

The replacement export must provide:

- `image_encoder.onnx`: float32 input named `image`, shape `[batch, 3, imageSize, imageSize]`; float32 output named `embedding`
- `text_encoder.onnx`: int32 input named `text`, shape `[batch, contextLength]`; float32 output named `embedding`
- Image and text outputs with the same dimension and L2-normalized rows
- A CLIP-compatible byte-pair tokenizer serialized as `tokenizer.json`
- A `manifest.json` containing image size/normalization, embedding dimensions, file hashes, validation results, and model-license metadata

The current `sqlite-vec` schema uses 512-dimensional vectors. Prefer a replacement with a 512-dimensional projection. A different dimension requires changing the `photo_embeddings` table declaration in `src/database.ts`, incrementing the model/manifest format, and validating the automatic index reset/migration path.

## Export validation

Extend or replace `scripts/export_mobile_assets.py` so it still:

1. Exports separate image and text encoders at ONNX opset 18.
2. Normalizes both output tensors.
3. Validates both graphs with the ONNX checker and CPU ONNX Runtime.
4. Measures compressed text embeddings against their float32 reference on the validation query set.
5. Confirms matching image/text dimensions.
6. Writes byte sizes and SHA-256 hashes after the final files are selected.

Then run:

```bash
pnpm verify:assets
pnpm check
pnpm exec expo export --platform all
pnpm verify:publish
```

Changing `modelId` causes the app to clear incompatible embeddings and rebuild the local index on the next refresh. Benchmark the replacement on physical devices and rerun the labeled desktop retrieval evaluation before choosing it for release; a smaller model can materially change both speed and search quality.

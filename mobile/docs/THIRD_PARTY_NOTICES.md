# Third-party model and software notices

This is a release-review inventory, not a substitute for the license files packaged by dependency managers or for legal advice. Preserve applicable notices in distributed source and binaries.

## Bundled model

The current model manifest identifies `MobileCLIP2-S0:dfndr2b:text-dynamic-uint8`.

- MobileCLIP software: Apple Inc., MIT License
- MobileCLIP model weights: Apple Machine Learning Research Model License Agreement
- Upstream license files: [software license](https://github.com/apple/ml-mobileclip/blob/main/LICENSE), [model terms](https://github.com/apple/ml-mobileclip/blob/main/LICENSE_MODELS), and [acknowledgements](https://github.com/apple/ml-mobileclip/blob/main/ACKNOWLEDGEMENTS)

The model terms limit the checkpoint to research purposes and exclude commercial product use. Converting or quantizing the weights to ONNX does not remove that restriction. Replace the weights with a model whose terms fit the intended release, or obtain separate rights, before treating a public/commercial release as cleared.

## Mobile application components

- React and React Native: Meta Platforms, Inc.; MIT License
- Expo SDK modules: 650 Industries, Inc.; MIT License
- ONNX Runtime: Microsoft Corporation; MIT License
- sqlite-vec: Alex Garcia; MIT License or Apache License 2.0
- expo-ocr-kit: Baran Erdem; MIT License
- jpeg-js: Eugene Ware; BSD-style license
- Apple Vision and Android ML Kit are operating-system/platform services used for on-device OCR; review their platform terms with the final binary.

The exact transitive dependency versions are locked in [`pnpm-lock.yaml`](../pnpm-lock.yaml). Regenerate and review the production dependency license inventory after each dependency update.

## Desktop components

- PyTorch: BSD-style license
- OpenCLIP: MIT License
- Pillow: HPND License
- NumPy: BSD-3-Clause License
- Streamlit: Apache License 2.0
- Tesseract OCR, when installed separately: Apache License 2.0

Downloaded model weights can have terms that differ from the code used to load them. The selected checkpoint's terms control its permitted use.

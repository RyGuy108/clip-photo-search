from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory


VALIDATION_QUERIES = (
    "dog on a beach",
    "flight screenshots from 2025",
    "a red car at night",
    "restaurant receipt",
    "family birthday party",
    "snowy mountain landscape",
    "aerial city skyline",
    "handwritten notes on white paper",
    "friends at a concert",
    "small brown dog playing in grass",
)


def main() -> int:
    parser = argparse.ArgumentParser(description="Export MobileCLIP2-S0 for the Expo app")
    parser.add_argument("--output", type=Path, default=Path("mobile/assets/models"))
    parser.add_argument("--cache-dir", type=Path, default=Path(".model-cache"))
    parser.add_argument(
        "--text-quantization",
        choices=("dynamic-uint8", "none"),
        default="dynamic-uint8",
        help="Compress transformer and embedding weights with ONNX Runtime",
    )
    parser.add_argument(
        "--minimum-text-cosine",
        type=float,
        default=0.94,
        help="Reject a compressed text model below this validation similarity",
    )
    args = parser.parse_args()
    if not 0.94 <= args.minimum_text_cosine <= 1:
        parser.error("--minimum-text-cosine must be between 0.94 and 1")
    args.output.mkdir(parents=True, exist_ok=True)
    args.cache_dir.mkdir(parents=True, exist_ok=True)

    try:
        import numpy as np
        import onnx
        import onnxruntime as ort
        from onnxruntime.quantization import QuantType, quantize_dynamic
        from onnxruntime.quantization.shape_inference import quant_pre_process
        import open_clip
        import torch
        from torch import nn
        from timm.utils.model import reparameterize_model
    except ImportError as error:
        raise SystemExit(
            "Install the project with its export extra first: pip install -e '.[export]'"
        ) from error

    model_name = "MobileCLIP2-S0"
    pretrained = "dfndr2b"
    model, _, _ = open_clip.create_model_and_transforms(
        model_name,
        pretrained=pretrained,
        device="cpu",
        cache_dir=str(args.cache_dir),
    )
    preprocess = model.visual.preprocess_cfg
    image_size = int(preprocess["size"][0])
    tokenizer = open_clip.get_tokenizer(model_name)
    context_length = int(tokenizer.context_length)
    model = reparameterize_model(model, inplace=False).eval()

    # Force the portable attention path. PyTorch's inference fast path emits
    # aten::_native_multi_head_attention, which ONNX Runtime cannot load.
    torch.backends.mha.set_fastpath_enabled(False)

    class ImageEncoder(nn.Module):
        def __init__(self, clip_model: nn.Module) -> None:
            super().__init__()
            self.clip_model = clip_model

        def forward(self, image: torch.Tensor) -> torch.Tensor:
            features = self.clip_model.encode_image(image)
            return features / features.norm(dim=-1, keepdim=True)

    class TextEncoder(nn.Module):
        def __init__(self, clip_model: nn.Module) -> None:
            super().__init__()
            self.clip_model = clip_model

        def forward(self, text: torch.Tensor) -> torch.Tensor:
            features = self.clip_model.encode_text(text.to(dtype=torch.long))
            return features / features.norm(dim=-1, keepdim=True)

    export_options = {
        "opset_version": 18,
        "do_constant_folding": True,
        "dynamo": False,
    }
    with TemporaryDirectory(prefix=".mobileclip-export-", dir=args.output) as temporary:
        temporary_path = Path(temporary)
        image_path = temporary_path / "image_encoder.onnx"
        text_fp32_path = temporary_path / "text_encoder.fp32.onnx"
        text_selected_path = text_fp32_path

        with torch.inference_mode():
            torch.onnx.export(
                ImageEncoder(model).eval(),
                torch.zeros(
                    (1, 3, image_size, image_size),
                    dtype=torch.float32,
                ),
                image_path,
                input_names=["image"],
                output_names=["embedding"],
                dynamic_axes={"image": {0: "batch"}, "embedding": {0: "batch"}},
                **export_options,
            )
            torch.onnx.export(
                TextEncoder(model).eval(),
                torch.zeros((1, context_length), dtype=torch.int32),
                text_fp32_path,
                input_names=["text"],
                output_names=["embedding"],
                dynamic_axes={"text": {0: "batch"}, "embedding": {0: "batch"}},
                **export_options,
            )

        if args.text_quantization == "dynamic-uint8":
            text_preprocessed_path = temporary_path / "text_encoder.preprocessed.onnx"
            text_selected_path = temporary_path / "text_encoder.uint8.onnx"
            # Symbolic inference cannot resolve the exporter's dynamic Reshape,
            # but ONNX shape inference and graph optimization are still useful.
            quant_pre_process(
                text_fp32_path,
                text_preprocessed_path,
                skip_symbolic_shape=True,
            )
            quantize_dynamic(
                text_preprocessed_path,
                text_selected_path,
                weight_type=QuantType.QUInt8,
                per_channel=True,
            )

        for model_path in (image_path, text_selected_path):
            onnx.checker.check_model(str(model_path))

        validation = _validate_models(
            image_path=image_path,
            text_fp32_path=text_fp32_path,
            text_selected_path=text_selected_path,
            tokenizer=tokenizer,
            image_size=image_size,
            ort=ort,
            np=np,
        )
        if validation["minimumTextCosine"] < args.minimum_text_cosine:
            raise RuntimeError(
                "Compressed text-model similarity "
                f"{validation['minimumTextCosine']:.4f} is below "
                f"{args.minimum_text_cosine:.4f}"
            )

        final_image_path = args.output / "image_encoder.onnx"
        final_text_path = args.output / "text_encoder.onnx"
        shutil.copyfile(image_path, final_image_path)
        shutil.copyfile(text_selected_path, final_text_path)

    merges = [
        list(pair)
        for pair, _ in sorted(tokenizer.bpe_ranks.items(), key=lambda item: item[1])
    ]
    tokenizer_payload = {
        "encoder": tokenizer.encoder,
        "merges": merges,
        "sotTokenId": tokenizer.sot_token_id,
        "eotTokenId": tokenizer.eot_token_id,
        "contextLength": tokenizer.context_length,
    }
    (args.output / "tokenizer.json").write_text(
        json.dumps(tokenizer_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    image_metadata = _file_metadata(args.output / "image_encoder.onnx")
    text_metadata = _file_metadata(args.output / "text_encoder.onnx")
    model_id = f"{model_name}:{pretrained}:text-{args.text_quantization}"
    (args.output / "manifest.json").write_text(
        json.dumps(
            {
                "formatVersion": 2,
                "modelId": model_id,
                "modelLicense": {
                    "name": "Apple Machine Learning Research Model License Agreement",
                    "url": "https://github.com/apple/ml-mobileclip/blob/main/LICENSE_MODELS",
                    "commercialUse": False,
                },
                "embeddingDimensions": validation["embeddingDimensions"],
                "imageSize": image_size,
                "imageMean": list(preprocess["mean"]),
                "imageStd": list(preprocess["std"]),
                "textQuantization": args.text_quantization,
                "validation": validation,
                "modelFiles": {
                    "imageEncoder": image_metadata,
                    "textEncoder": text_metadata,
                },
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    total_megabytes = (image_metadata["bytes"] + text_metadata["bytes"]) / (1024 * 1024)
    print(
        f"Exported {model_id} to {args.output} "
        f"({total_megabytes:.1f} MB, minimum cosine "
        f"{validation['minimumTextCosine']:.4f})"
    )
    return 0


def _validate_models(
    *,
    image_path: Path,
    text_fp32_path: Path,
    text_selected_path: Path,
    tokenizer: object,
    image_size: int,
    ort: object,
    np: object,
) -> dict[str, int | float]:
    tokens = tokenizer(list(VALIDATION_QUERIES)).numpy().astype(np.int32)
    providers = ["CPUExecutionProvider"]
    fp32_session = ort.InferenceSession(str(text_fp32_path), providers=providers)
    selected_session = ort.InferenceSession(str(text_selected_path), providers=providers)
    fp32_embeddings = fp32_session.run(["embedding"], {"text": tokens})[0]
    selected_embeddings = selected_session.run(["embedding"], {"text": tokens})[0]
    similarities = np.sum(fp32_embeddings * selected_embeddings, axis=1) / (
        np.linalg.norm(fp32_embeddings, axis=1)
        * np.linalg.norm(selected_embeddings, axis=1)
    )

    image_session = ort.InferenceSession(str(image_path), providers=providers)
    image_input = np.linspace(
        0,
        1,
        num=3 * image_size * image_size,
        dtype=np.float32,
    ).reshape(1, 3, image_size, image_size)
    image_embedding = image_session.run(["embedding"], {"image": image_input})[0]
    if image_embedding.ndim != 2 or selected_embeddings.ndim != 2:
        raise RuntimeError("Exported model returned an unexpected embedding shape")
    if image_embedding.shape[1] != selected_embeddings.shape[1]:
        raise RuntimeError("Image and text encoders returned different dimensions")

    return {
        "queryCount": len(VALIDATION_QUERIES),
        "minimumTextCosine": float(similarities.min()),
        "meanTextCosine": float(similarities.mean()),
        "embeddingDimensions": int(image_embedding.shape[1]),
    }


def _file_metadata(path: Path) -> dict[str, int | str]:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return {"bytes": path.stat().st_size, "sha256": digest.hexdigest()}


if __name__ == "__main__":
    raise SystemExit(main())

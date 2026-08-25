from __future__ import annotations

from pathlib import Path
from typing import Protocol, Sequence

from clip_photo_search.config import Settings
from clip_photo_search.models import Vector


class Embedder(Protocol):
    @property
    def model_id(self) -> str: ...

    def embed_images(self, paths: Sequence[Path]) -> list[Vector]: ...

    def embed_text(self, text: str) -> Vector: ...


class OpenClipEmbedder:
    """Shared image/text encoder backed by OpenCLIP."""

    def __init__(self, settings: Settings):
        try:
            import open_clip
            import torch
        except ImportError as error:
            raise RuntimeError(
                "ML dependencies are not installed. Run `pip install -e .` in the project folder."
            ) from error

        self._torch = torch
        self._device = _choose_device(torch, settings.device)
        self._model_id = settings.model_id
        settings.model_cache_dir.mkdir(parents=True, exist_ok=True)

        try:
            model, _, preprocess = open_clip.create_model_and_transforms(
                settings.model_name,
                pretrained=settings.pretrained,
                device=self._device,
                cache_dir=str(settings.model_cache_dir),
            )
        except Exception as error:
            raise RuntimeError(
                f"Could not load {settings.model_id}. The first run may need internet access "
                "to download model weights."
            ) from error

        self._model = model.eval()
        self._preprocess = preprocess
        self._tokenizer = open_clip.get_tokenizer(settings.model_name)

    @property
    def model_id(self) -> str:
        return self._model_id

    @property
    def device(self) -> str:
        return self._device

    def embed_images(self, paths: Sequence[Path]) -> list[Vector]:
        if not paths:
            return []
        try:
            from PIL import Image, ImageOps
        except ImportError as error:
            raise RuntimeError("Pillow is required to load photos") from error

        tensors = []
        for path in paths:
            with Image.open(path) as image:
                prepared_image = ImageOps.exif_transpose(image).convert("RGB")
                tensors.append(self._preprocess(prepared_image))

        batch = self._torch.stack(tensors).to(self._device)
        with self._torch.inference_mode():
            features = self._model.encode_image(batch)
            features = features / features.norm(dim=-1, keepdim=True)
        return [tuple(float(value) for value in row) for row in features.float().cpu().tolist()]

    def embed_text(self, text: str) -> Vector:
        clean_text = text.strip()
        if not clean_text:
            raise ValueError("Search text cannot be empty")
        tokens = self._tokenizer([clean_text]).to(self._device)
        with self._torch.inference_mode():
            features = self._model.encode_text(tokens)
            features = features / features.norm(dim=-1, keepdim=True)
        return tuple(float(value) for value in features[0].float().cpu().tolist())


def _choose_device(torch: object, requested: str) -> str:
    if requested != "auto":
        return requested
    if torch.cuda.is_available():
        return "cuda"
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    return "cpu"

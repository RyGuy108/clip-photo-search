from __future__ import annotations

from math import isfinite, sqrt
from typing import Iterable


def normalize_vector(values: Iterable[float]) -> tuple[float, ...]:
    vector = tuple(float(value) for value in values)
    if not vector:
        raise ValueError("Embedding vectors cannot be empty")
    if not all(isfinite(value) for value in vector):
        raise ValueError("Embedding vectors must contain only finite numbers")

    magnitude = sqrt(sum(value * value for value in vector))
    if magnitude == 0:
        raise ValueError("Embedding vectors cannot have zero magnitude")
    return tuple(value / magnitude for value in vector)


def dot_product(left: Iterable[float], right: Iterable[float]) -> float:
    left_values = tuple(left)
    right_values = tuple(right)
    if len(left_values) != len(right_values):
        raise ValueError("Embedding dimensions do not match")
    return sum(a * b for a, b in zip(left_values, right_values, strict=True))


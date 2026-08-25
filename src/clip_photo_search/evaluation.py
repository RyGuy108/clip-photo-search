from __future__ import annotations

from dataclasses import asdict, dataclass
import json
from pathlib import Path
from typing import Any, Protocol

from clip_photo_search.models import SearchResult


class Searcher(Protocol):
    def search(self, text: str, limit: int = 20) -> list[SearchResult]: ...


@dataclass(frozen=True, slots=True)
class EvaluationCase:
    query: str
    relevant: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class CaseResult:
    query: str
    relevant: tuple[str, ...]
    retrieved: tuple[str, ...]
    first_relevant_rank: int | None
    hit: bool


@dataclass(frozen=True, slots=True)
class EvaluationReport:
    k: int
    query_count: int
    recall_at_k: float
    mean_reciprocal_rank: float
    cases: tuple[CaseResult, ...]

    def to_json(self) -> str:
        return json.dumps(asdict(self), indent=2)


def load_cases(path: Path) -> list[EvaluationCase]:
    raw: Any = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError("Evaluation file must contain a JSON array")
    cases: list[EvaluationCase] = []
    for index, item in enumerate(raw):
        if not isinstance(item, dict) or not isinstance(item.get("query"), str):
            raise ValueError(f"Evaluation case {index + 1} needs a string query")
        relevant = item.get("relevant")
        if not isinstance(relevant, list) or not relevant or not all(
            isinstance(value, str) for value in relevant
        ):
            raise ValueError(f"Evaluation case {index + 1} needs a non-empty relevant list")
        cases.append(EvaluationCase(item["query"], tuple(relevant)))
    return cases


def evaluate(searcher: Searcher, cases: list[EvaluationCase], k: int = 10) -> EvaluationReport:
    if k <= 0:
        raise ValueError("k must be positive")
    case_results: list[CaseResult] = []
    reciprocal_rank_total = 0.0

    for case in cases:
        results = searcher.search(case.query, limit=k)
        retrieved = tuple(str(result.source_path) for result in results)
        first_rank = _first_relevant_rank(results, case.relevant)
        if first_rank is not None:
            reciprocal_rank_total += 1 / first_rank
        case_results.append(
            CaseResult(
                query=case.query,
                relevant=case.relevant,
                retrieved=retrieved,
                first_relevant_rank=first_rank,
                hit=first_rank is not None,
            )
        )

    count = len(case_results)
    hits = sum(result.hit for result in case_results)
    return EvaluationReport(
        k=k,
        query_count=count,
        recall_at_k=hits / count if count else 0.0,
        mean_reciprocal_rank=reciprocal_rank_total / count if count else 0.0,
        cases=tuple(case_results),
    )


def _first_relevant_rank(results: list[SearchResult], relevant: tuple[str, ...]) -> int | None:
    normalized = {value.replace("\\", "/") for value in relevant}
    for rank, result in enumerate(results, start=1):
        path = str(result.source_path).replace("\\", "/")
        if any(path == value or path.endswith(f"/{value}") for value in normalized):
            return rank
    return None


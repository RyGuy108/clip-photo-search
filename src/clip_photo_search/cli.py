from __future__ import annotations

import argparse
from pathlib import Path
import subprocess
import sys

from clip_photo_search.config import Settings
from clip_photo_search.evaluation import evaluate, load_cases
from clip_photo_search.models import SearchFilters
from clip_photo_search.service import create_service
from clip_photo_search.store import VectorStore


def build_parser() -> argparse.ArgumentParser:
    defaults = Settings.from_env()
    parser = argparse.ArgumentParser(
        prog="clip-photo-search",
        description="Private natural-language search for a local photo folder.",
    )
    parser.add_argument("--data-dir", type=Path, default=defaults.data_dir)
    parser.add_argument("--model", default=defaults.model_name)
    parser.add_argument("--pretrained", default=defaults.pretrained)
    parser.add_argument("--device", default=defaults.device, help="auto, cpu, mps, or cuda")
    parser.add_argument("--batch-size", type=int, default=defaults.batch_size)
    parser.add_argument(
        "--ocr",
        action="store_true",
        default=defaults.enable_ocr,
        help="Extract text with optional Tesseract OCR while indexing",
    )

    commands = parser.add_subparsers(dest="command", required=True)
    index = commands.add_parser("index", help="Index or refresh a photo folder")
    index.add_argument("folder", type=Path)

    search = commands.add_parser("search", help="Search the indexed photos")
    search.add_argument("query")
    search.add_argument("--limit", type=int, default=20)
    search.add_argument("--after", help="Only photos captured on or after YYYY-MM-DD")
    search.add_argument("--before", help="Only photos captured before YYYY-MM-DD")
    search.add_argument("--screenshots", action="store_true")
    search.add_argument("--near", help="Latitude,longitude")
    search.add_argument("--radius-km", type=float, default=25.0)

    evaluation = commands.add_parser("evaluate", help="Evaluate search against labeled queries")
    evaluation.add_argument("dataset", type=Path, help="JSON evaluation cases")
    evaluation.add_argument("--k", type=int, default=10)
    evaluation.add_argument("--output", type=Path)

    commands.add_parser("stats", help="Show local index information")
    serve = commands.add_parser("serve", help="Launch the local web interface")
    serve.add_argument("--port", type=int, default=8501)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    settings = Settings(
        data_dir=args.data_dir,
        model_name=args.model,
        pretrained=args.pretrained,
        device=args.device,
        batch_size=max(1, args.batch_size),
        enable_ocr=args.ocr,
    )

    if args.command == "serve":
        return _serve(settings, args.port)
    if args.command == "stats":
        stats = VectorStore(settings.database_path).stats()
        print(f"Photos: {stats.photo_count}")
        print(f"Model: {stats.model_id or 'not initialized'}")
        print(f"Database: {stats.database_bytes / (1024 * 1024):.2f} MB")
        return 0

    try:
        service = create_service(settings)
        print(f"Using {service.embedder.model_id} on {service.embedder.device}")
    except (RuntimeError, ValueError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1

    if args.command == "index":
        try:
            stats = service.index_folder(args.folder, _print_progress)
        except (RuntimeError, ValueError) as error:
            print(f"Error: {error}", file=sys.stderr)
            return 1
        print(
            f"Indexed {stats.indexed}, unchanged {stats.unchanged}, removed {stats.removed}, "
            f"failed {stats.failed} in {stats.elapsed_seconds:.1f}s"
        )
        for error in stats.errors:
            print(f"Warning: {error}", file=sys.stderr)
        return 1 if stats.failed and stats.indexed == 0 else 0

    if args.command == "evaluate":
        try:
            report = evaluate(service, load_cases(args.dataset), args.k)
        except (OSError, RuntimeError, ValueError) as error:
            print(f"Error: {error}", file=sys.stderr)
            return 1
        rendered = report.to_json()
        if args.output:
            args.output.write_text(rendered + "\n", encoding="utf-8")
            print(f"Wrote {args.output}")
        print(f"Recall@{report.k}: {report.recall_at_k:.1%}")
        print(f"MRR: {report.mean_reciprocal_rank:.3f}")
        return 0

    try:
        filters = _search_filters(args)
        results = service.search(args.query, args.limit, filters)
    except (RuntimeError, ValueError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1
    if not results:
        print("No indexed photos found. Run the index command first.")
        return 0
    for rank, result in enumerate(results, start=1):
        print(f"{rank:>2}. {result.score: .4f}  {result.source_path}")
    return 0


def _search_filters(args: argparse.Namespace) -> SearchFilters:
    latitude: float | None = None
    longitude: float | None = None
    if args.near:
        try:
            latitude_text, longitude_text = args.near.split(",", 1)
            latitude = float(latitude_text)
            longitude = float(longitude_text)
        except ValueError as error:
            raise ValueError("--near must be formatted as latitude,longitude") from error
        if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
            raise ValueError("--near coordinates are out of range")
    if args.radius_km <= 0:
        raise ValueError("--radius-km must be positive")
    return SearchFilters(
        captured_after=args.after,
        captured_before=args.before,
        screenshot_only=args.screenshots,
        latitude=latitude,
        longitude=longitude,
        radius_km=args.radius_km if latitude is not None else None,
    )


def _print_progress(processed: int, total: int, path: Path, failures: int) -> None:
    print(f"\r{processed}/{total}  failures={failures}  {path.name[:50]:<50}", end="", flush=True)
    if processed == total:
        print()


def _serve(settings: Settings, port: int) -> int:
    environment = {
        "CLIP_PHOTO_SEARCH_HOME": str(settings.data_dir),
        "CLIP_PHOTO_SEARCH_MODEL": settings.model_name,
        "CLIP_PHOTO_SEARCH_PRETRAINED": settings.pretrained,
        "CLIP_PHOTO_SEARCH_DEVICE": settings.device,
        "CLIP_PHOTO_SEARCH_BATCH_SIZE": str(settings.batch_size),
        "CLIP_PHOTO_SEARCH_OCR": "1" if settings.enable_ocr else "0",
        "STREAMLIT_BROWSER_GATHER_USAGE_STATS": "false",
        "STREAMLIT_SERVER_HEADLESS": "true",
    }
    ui_path = Path(__file__).with_name("ui.py")
    command = [
        sys.executable,
        "-m",
        "streamlit",
        "run",
        str(ui_path),
        "--server.port",
        str(port),
        "--browser.gatherUsageStats",
        "false",
    ]
    import os

    try:
        return subprocess.call(command, env={**os.environ, **environment})
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    raise SystemExit(main())

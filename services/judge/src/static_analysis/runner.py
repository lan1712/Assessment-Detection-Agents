"""Bounded subprocess runner for static analysis PoC."""

import json
import subprocess
import sys

from pathlib import Path
from static_analysis.result import normalize_result, technical_error


MAX_SOURCE_BYTES = 256 * 1024
PARSER_TIMEOUT_SECONDS = 10

SUPPORTED_LANGUAGES = {"cpp", "python"}


def analyze_bounded(source: str, language: str) -> dict:
    """Analyze source in a resource-limited subprocess."""
    if not isinstance(source, str):
        raise ValueError("source must be a string")

    if language not in SUPPORTED_LANGUAGES:
        raise ValueError("Unsupported language")

    if len(source.encode("utf-8")) > MAX_SOURCE_BYTES:
        raise ValueError("Source exceeds maximum size")

    request = json.dumps({
        "source": source,
        "language": language,
    })

    src_dir = Path(__file__).resolve().parents[1]

    env = {
        "PYTHONPATH": str(src_dir),
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONNOUSERSITE": "1",
    }

    try:
        completed = subprocess.run(
            [sys.executable, "-P", "-m", "static_analysis.worker"],
            input=request,
            text=True,
            encoding="utf-8",
            capture_output=True,
            timeout=PARSER_TIMEOUT_SECONDS,
            env=env,
            cwd=src_dir,
            check=False,
        )

    except subprocess.TimeoutExpired:
        return technical_error(language, "PARSER_TIMEOUT")

    except OSError:
        return technical_error(language, "WORKER_START_FAILED")

    if completed.returncode != 0:
        return technical_error(language, "PARSER_WORKER_FAILED")

    try:
        result = json.loads(completed.stdout)
    except (ValueError, TypeError):
        return technical_error(language, "INVALID_WORKER_RESPONSE")

    return normalize_result(result, language)

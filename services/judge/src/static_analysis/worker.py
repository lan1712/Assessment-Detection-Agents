"""Resource-limited worker for static analysis PoC."""

import json
import resource
import sys


MEMORY_LIMIT_BYTES = 256 * 1024 * 1024


def apply_memory_limit() -> None:
    """Limit the worker's virtual address space."""
    resource.setrlimit(
        resource.RLIMIT_AS,
        (MEMORY_LIMIT_BYTES, MEMORY_LIMIT_BYTES),
    )


def technical_error(code: str) -> dict:
    """Return a technical failure without fabricated metrics."""
    return {
        "status": "TECHNICAL_ERROR",
        "metrics": None,
        "error_code": code,
    }


def main() -> None:
    try:
        apply_memory_limit()
    except Exception:
        result = technical_error("MEMORY_LIMIT_SETUP_FAILED")
    else:
        try:
            from static_analysis.analyzer import analyze_source

            request = json.load(sys.stdin)

            result = analyze_source(
                request["source"],
                request["language"],
            )

        except MemoryError:
            result = technical_error("MEMORY_LIMIT_EXCEEDED")

        except Exception:
            result = technical_error("ANALYSIS_FAILED")

    json.dump(result, sys.stdout, ensure_ascii=True)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()

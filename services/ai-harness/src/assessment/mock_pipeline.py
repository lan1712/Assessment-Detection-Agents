"""Run one synthetic evidence-to-response flow using the local Mock Provider."""

import argparse
import json
from pathlib import Path
from typing import Any

from ..prompts import build_prompt
from ..providers.mock_provider import MockProvider


def run_mock_pipeline(
    method: str, inputs: dict[str, Any], provider: MockProvider
) -> dict[str, Any]:
    return provider.generate(build_prompt(method, inputs))


def main() -> None:
    parser = argparse.ArgumentParser(description="Run a local synthetic A/B/C mock demo.")
    parser.add_argument("method", choices=("A", "B", "C"))
    parser.add_argument("evidence", type=Path, help="Pre-sanitized synthetic input JSON")
    parser.add_argument("responses", type=Path, help="Scripted Mock Provider responses JSON")
    args = parser.parse_args()

    try:
        inputs = json.loads(args.evidence.read_text(encoding="utf-8"))
        provider = MockProvider.from_file(args.responses)
        response = run_mock_pipeline(args.method, inputs, provider)
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Mock pipeline error - {exc}\n")

    print(f"{args.method} MOCK {response['status']}")


if __name__ == "__main__":
    main()

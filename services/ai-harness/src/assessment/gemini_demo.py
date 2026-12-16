"""Offline Gemini demo with a pinned synthetic exercise. No Worker or database writes."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

from ..providers.gemini import MODEL, mock_gemini, scripted_transport
from .grade_v1 import _grade


SAMPLE = Path(__file__).resolve().parents[2] / "tests/fixtures/scoring/input.json"
# Pin the reviewed two-line example, allowing Git's CRLF checkout on Windows.
SAMPLE_SHA256 = "be09e3aee7cbec20b0265f0f1c8b2dbf359a0b46c7b984a14498d714c3dfa01e"
VIVA_INSTRUCTIONS = (
    "Give two distinct oral questions with lecturer answers. "
    "Use only the supplied one-based matched line numbers. Both operands are integers. "
    "Ask how the operation determines the result, then ask how changing the operator "
    "would change a concrete example. Keep each answer strictly about this expression, "
    "without analogies, unrelated algorithms, invented tests or unsupported claims."
)


class DemoProvider:
    def __init__(self, provider, limit):
        self.provider = provider
        self.limit = limit
        self.calls = 0

    def generate(self, request):
        if self.calls >= self.limit:
            raise ValueError("DEMO_CALL_LIMIT")
        # Keep local toolkit instructions private. Use only the demo instructions.
        envelope = json.loads(request)
        prompt = json.loads(envelope["prompt"])
        kind = envelope["response_kind"]
        if kind == "viva_questions":
            prompt["instructions"] = VIVA_INSTRUCTIONS
        elif kind == "feedback_candidate":
            # Student feedback never needs the similarity report, marks or answer key.
            prompt = {
                "instructions": "Give the student one brief observation on readability and one "
                                "actionable suggestion in Vietnamese. No questions, answers, code, "
                                "marks, accusations, or guesses about tests.",
                "data": {k: prompt["data"][k] for k in ("problem", "source")},
            }
        else:
            prompt["instructions"] = (
                "Review this synthetic Python exercise. For style, assess naming and readability. "
                "Use the exact rubric key and cite source as evidence. Do not invent test results."
            )
        envelope["prompt"] = json.dumps(prompt)
        self.calls += 1
        return self.provider.generate(json.dumps(envelope))


def run(schema_dir, method, *, mock=False):
    if mock is not True:
        raise ValueError("LIVE_DISABLED")
    if method not in ("A", "C"):
        raise ValueError("UNSUPPORTED_METHOD")
    raw = SAMPLE.read_text(encoding="utf-8")
    if sha256(raw.encode()).hexdigest() != SAMPLE_SHA256:
        raise ValueError("SAMPLE_CHANGED")
    inputs = json.loads(raw)
    script = json.loads(SAMPLE.with_name("scripts.json").read_text(encoding="utf-8"))[method]
    if method == "C":
        viva_path = SAMPLE.parents[1] / "viva/high_risk_sum.json"
        viva = json.loads(viva_path.read_text(encoding="utf-8"))
        inputs["similarity"] = viva["similarity"]
        script.append({"status": "OK", "candidate": viva["questions"]})
    with mock_gemini(scripted_transport(script)) as adapter:
        provider = DemoProvider(adapter, 1 if method == "A" else 5)
        output, repairs = _grade(inputs, schema_dir, provider, method)
        return {"source_mode": "MOCK", "target_model": MODEL, "method": method,
                "synthetic": True, "calls": provider.calls, "repair_rounds": repairs, "output": output}


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("schema_dir", type=Path)
    parser.add_argument("--method", choices=["A", "C"], default="C")
    parser.add_argument("--mock", action="store_true", required=True,
                        help="Run only the in-memory Gemini simulation")
    args = parser.parse_args()
    try:
        result = run(args.schema_dir, args.method, mock=args.mock)
    except (ValueError, OSError, KeyError) as exc:
        parser.exit(1, f"Gemini demo failed: {exc}\n")
    # PowerShell may decode piped native output with a legacy Windows code page.
    print(json.dumps(result, ensure_ascii=not sys.stdout.isatty(), indent=2))


if __name__ == "__main__":
    main()

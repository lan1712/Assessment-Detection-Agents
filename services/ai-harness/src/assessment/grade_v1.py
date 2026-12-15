"""Exercise Gemini structured output offline with the synthetic scoring fixtures."""
import argparse
import json
from pathlib import Path

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

from ..providers.gemini import MODEL, mock_gemini, scripted_transport
from .score_mock import score_run


def grade(inputs, schema_dir, transport, *, method="A"):
    with mock_gemini(transport) as provider:
        return _grade(inputs, schema_dir, provider, method)


def _grade(inputs, schema_dir, provider, method):
    if method not in ("A", "C"):
        raise ValueError("UNSUPPORTED_METHOD")
    names = ["ab_candidate"] if method == "A" else ["criterion_candidate", "feedback_candidate", "viva_candidate"]
    for name in [*names, "validated_output"]:
        schema = json.loads((schema_dir / f"ai_{name}.schema.json").read_text(encoding="utf-8"))
        try:
            Draft202012Validator.check_schema(schema)
        except SchemaError:
            raise ValueError(f"Invalid local schema: {name}") from None
    return score_run(method, inputs, provider, schema_dir)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("schema_dir", type=Path)
    parser.add_argument("--method", choices=("A", "C"), default="A")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2] / "tests/fixtures"

    def load(path):
        return json.loads((root / path).read_text(encoding="utf-8"))

    try:
        inputs = load("scoring/input.json")
        script = load("scoring/scripts.json")[args.method]
        if args.method == "C":
            viva = load("viva/high_risk_sum.json")
            inputs["similarity"] = viva["similarity"]
            script.append({"status": "OK", "candidate": viva["questions"]})
        output, repairs = grade(inputs, args.schema_dir, scripted_transport(script), method=args.method)
    except (ValueError, OSError, KeyError) as exc:
        parser.exit(1, f"Gemini mock failed: {exc}\n")
    print(json.dumps({"source_mode": "MOCK", "target_model": MODEL,
                      "method": args.method, "repair_rounds": repairs,
                      "output": output}, indent=2))


if __name__ == "__main__":
    main()

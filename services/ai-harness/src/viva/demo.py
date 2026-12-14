"""Run the synthetic Viva handoff through the regular scoring pipeline."""
import argparse
import json
from pathlib import Path

from ..assessment.score_mock import score_run
from ..providers.mock_provider import MockProvider


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("schema_dir", type=Path)
    parser.add_argument("--method", choices=("C", "OFFICIAL"), default="C")
    args = parser.parse_args()
    fixtures = Path(__file__).resolve().parents[2] / "tests" / "fixtures"
    try:
        evidence = json.loads((fixtures / "scoring/input.json").read_text(encoding="utf-8"))
        scripts = json.loads((fixtures / "scoring/scripts.json").read_text(encoding="utf-8"))
        viva = json.loads((fixtures / "viva/high_risk_sum.json").read_text(encoding="utf-8"))
        evidence["similarity"] = viva["similarity"]
        provider = MockProvider([*scripts[args.method], {"status": "OK", "candidate": viva["questions"]}])
        output, repairs = score_run(args.method, evidence, provider, args.schema_dir)
    except (KeyError, ValueError, OSError) as exc:
        parser.exit(1, f"Mock Viva failed: {exc}\n")
    print(json.dumps({"method": args.method, "source_mode": "MOCK", "repair_rounds": repairs,
                      "lecturer_questions": output["viva_questions"]}, indent=2))


if __name__ == "__main__":
    main()

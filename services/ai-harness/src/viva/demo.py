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
    parser.add_argument("--prompt-version", choices=("v2", "v3"), default="v3")
    parser.add_argument("--risk", choices=("low", "high"), default="high")
    parser.add_argument("--simulate-repair", action="store_true",
                        help="Insert one unsafe Mock feedback before the valid response")
    args = parser.parse_args()
    fixtures = Path(__file__).resolve().parents[2] / "tests" / "fixtures"
    try:
        evidence = json.loads((fixtures / "scoring/input.json").read_text(encoding="utf-8"))
        scripts = json.loads((fixtures / "scoring/scripts.json").read_text(encoding="utf-8"))
        viva = json.loads((fixtures / "viva/high_risk_sum.json").read_text(encoding="utf-8"))
        script = scripts[args.method]
        if args.simulate_repair:
            script.insert(-1, {"status": "OK", "candidate": {"feedback_for_student": "Solution: print(42)"}})
        if args.risk == "high":
            evidence["similarity"] = viva["similarity"]
            script.append({"status": "OK", "candidate": viva["questions"]})
        output, repairs = score_run(args.method, evidence, MockProvider(script), args.schema_dir,
                                    prompt_version=args.prompt_version)
    except (KeyError, ValueError, OSError) as exc:
        parser.exit(1, f"Mock Viva failed: {exc}\n")
    print(json.dumps({"method": args.method, "source_mode": "MOCK", "prompt_version": args.prompt_version,
                      "risk_level": evidence["similarity"]["risk_level"], "repair_rounds": repairs,
                      "scores": {row["criterion_key"]: row["score"] for row in output["criterion_scores"]},
                      "total_score": output["total_score"], "feedback_for_student": output["feedback_for_student"],
                      "plagiarism_flag": output["plagiarism_flag"],
                      "lecturer_questions": output["viva_questions"]}, indent=2))


if __name__ == "__main__":
    main()

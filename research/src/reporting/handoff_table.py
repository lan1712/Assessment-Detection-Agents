"""Summarize the single-sample TV3 mock handoff. The full study uses the offline evaluator."""
import argparse
import json
from pathlib import Path

from jsonschema import Draft202012Validator, SchemaError
from referencing import Registry


def summarize(records, sample_id, valid_output):
    if not isinstance(records, list):
        raise ValueError("expected a list of TV3 handoff records")
    seen = {}
    for row in records:
        if (not isinstance(row, dict) or row.get("source_mode") != "MOCK"
                or row.get("sample_id") != sample_id):
            raise ValueError("expected one synthetic sample and MOCK records")
        method = row.get("method")
        if method not in ("A", "B", "C", "OFFICIAL"):
            raise ValueError("unknown method")
        if method in seen:
            raise ValueError(f"duplicate record for {method}")
        output = row.get("output")
        seen[method] = ("VALID", output["total_score"]) if valid_output(output) else ("INVALID", None)
    return [(method, *seen.get(method, ("MISSING", None))) for method in ("A", "B", "C")]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("handoff", type=Path)
    parser.add_argument("output_schema", type=Path)
    parser.add_argument("sample_id")
    args = parser.parse_args()
    try:
        records = json.loads(args.handoff.read_text(encoding="utf-8"))
        schema = json.loads(args.output_schema.read_text(encoding="utf-8"))
        Draft202012Validator.check_schema(schema)
        validator = Draft202012Validator(schema, registry=Registry())
        result = summarize(records, args.sample_id, validator.is_valid)
    except (OSError, KeyError, ValueError, SchemaError) as exc:
        parser.exit(1, f"Handoff error: {exc}\n")
    print("| Method | Mock handoff | Total |")
    print("|---|---|---:|")
    for method, status, total in result:
        print(f"| {method} | {status} | {total if total is not None else '-'} |")


if __name__ == "__main__":
    main()

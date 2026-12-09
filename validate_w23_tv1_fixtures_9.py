#!/usr/bin/env python3
"""Validate the nine synthetic TV1 fixtures using a private local OpenAPI document."""

import argparse
import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker, SchemaError
from referencing import Registry
from referencing.exceptions import Unresolvable

FIXTURE_DIR = Path(__file__).resolve().parent / "services/judge/tests/contract/fixtures/v1.1"
CHECKS = {
    "JudgeRequest": ("judge_request.json", "judge_request_multi.json", "judge_request_python.json"),
    "JudgeResponse": (
        "judge_response_ac.json",
        "judge_response_wa.json",
        "judge_response_ce.json",
        "judge_response_multi.json",
        "judge_response_python_ac.json",
    ),
    "Error": ("technical_error.json",),
}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def load_validators(path):
    document = read_json(path)
    if document["openapi"] != "3.1.0" or document["info"]["version"] != "1.1-rc1":
        raise ValueError("expected the Judge OpenAPI 3.1.0 document, version 1.1-rc1")
    validators = {}
    for name in CHECKS:
        schema = document["components"]["schemas"][name]
        Draft202012Validator.check_schema(schema)
        # Resolve component references against the supplied document, with offline lookup.
        root = {"components": document["components"], "$ref": f"#/components/schemas/{name}"}
        validators[name] = Draft202012Validator(root, format_checker=FormatChecker(), registry=Registry())
    return validators


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schema", required=True, type=Path, help="path to the private OpenAPI JSON")
    parser.add_argument("--fixtures", type=Path, default=FIXTURE_DIR, help="fixture directory")
    args = parser.parse_args()
    try:
        validators = load_validators(args.schema)
    except SchemaError as exc:
        parser.exit(2, f"Invalid component schema at {list(exc.absolute_path)}\n")
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(2, f"Cannot load OpenAPI contract: {exc}\n")

    passed = 0
    total = sum(map(len, CHECKS.values()))
    for name, filenames in CHECKS.items():
        for filename in filenames:
            try:
                instance = read_json(args.fixtures / filename)
                errors = list(validators[name].iter_errors(instance))
            except (OSError, ValueError, Unresolvable) as exc:
                print(f"FAIL {filename}: {exc}", file=sys.stderr)
                continue
            if errors:
                for error in errors:
                    print(f"FAIL {filename} at {error.json_path}: {error.validator}", file=sys.stderr)
            else:
                print(f"PASS {filename}")
                passed += 1
    print(f"JSON Schema validation: {passed}/{total} PASS")
    return int(passed != total)


if __name__ == "__main__":
    sys.exit(main())

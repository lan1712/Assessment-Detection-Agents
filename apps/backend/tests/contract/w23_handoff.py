"""Read-only Worker handoff smoke. Run from repository root as a Python module."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry

from services.judge.tests.contract.validate_w23_tv1_fixtures_9 import read_json, load_validators


IDENTITY = ("job_id", "generation", "fencing_token", "submission_id", "source_sha256", "deployment_epoch")


def verify_identity(request, response, keys=IDENTITY):
    data = response["data"]
    for key in keys:
        if data[key] != request[key]:
            raise ValueError(f"identity mismatch: {key}")


def verify_judge(args):
    validators = load_validators(args.judge_schema)
    pairs = [("judge_request", "judge_response_ac"), ("judge_request", "judge_response_wa"),
             ("judge_request", "judge_response_ce"), ("judge_request_multi", "judge_response_multi"),
             ("judge_request_python", "judge_response_python_ac")]
    for req, res in pairs:
        request = read_json(args.judge_fixtures / (req + ".json"))
        response = read_json(args.judge_fixtures / (res + ".json"))
        if not validators["JudgeRequest"].is_valid(request) or not validators["JudgeResponse"].is_valid(response):
            raise ValueError(f"invalid Judge fixture: {req}/{res}")
        if hashlib.sha256(request["source_code"].encode()).hexdigest() != request["source_sha256"]:
            raise ValueError(f"source digest mismatch: {req}")
        verify_identity(request, response, (*IDENTITY, "resource_profile", "test_set_hash"))
    print(f"Judge: {len(pairs)} request/response pairs match the schema, source and job identity.")


def verify_static(args):
    document = read_json(args.judge_schema)
    root = {"components": document["components"], "$ref": "#/components/schemas/StaticResponse"}
    validator = Draft202012Validator(root, format_checker=FormatChecker(), registry=Registry())
    with ZipFile(args.static_zip) as bundle:
        for language, extension in [("python", "py"), ("cpp", "cpp")]:
            for suffix, source, status in [("", "sample", "OK"), ("_partial", "invalid", "PARTIAL")]:
                response = json.loads(bundle.read(f"static_response_{language}{suffix}.json"))
                if not validator.is_valid(response):
                    raise ValueError(f"invalid StaticResponse: {language} {status}")
                digest = hashlib.sha256(bundle.read(f"{source}.{extension}")).hexdigest()
                if response["data"]["source_sha256"] != digest or response["data"]["parse_status"] != status:
                    raise ValueError(f"static source or parse status mismatch: {language} {status}")
    print("Static: four RC1 responses match their synthetic source bytes and parse status.")


def verify_harness(args):
    validator = Draft202012Validator(read_json(args.ai_schema), format_checker=FormatChecker(), registry=Registry())
    records = read_json(args.ai_handoff)
    for method in ("C", "OFFICIAL"):
        matches = [r for r in records if r["method"] == method and r["sample_id"] == args.sample]
        if len(matches) != 1 or matches[0]["source_mode"] != "MOCK":
            raise ValueError(f"need one synthetic {method} assessment")
        output = matches[0]["output"]
        if not validator.is_valid(output):
            raise ValueError(f"invalid validated output: {method}")
        print(f"AI: {method} mock total {output['total_score']}; no persistence.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--judge-schema", type=Path, required=True)
    parser.add_argument("--judge-fixtures", type=Path, required=True)
    parser.add_argument("--static-zip", type=Path, required=True)
    parser.add_argument("--ai-schema", type=Path, required=True)
    parser.add_argument("--ai-handoff", type=Path, required=True)
    parser.add_argument("--sample", required=True)
    args = parser.parse_args()
    try:
        verify_judge(args)
        verify_static(args)
        verify_harness(args)
    except (ValueError, OSError, KeyError) as exc:
        parser.exit(1, f"Handoff failed: {exc}\n")


if __name__ == "__main__":
    main()

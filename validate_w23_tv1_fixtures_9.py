#!/usr/bin/env python3
"""Validate all 9 W23-TV1 synthetic fixtures against schemas extracted from Lite Pack RC1.

Source: TV1_Sandbox_W23_LITE_REVIEW.zip / TRA_CUU/openapi_judge_internal_v1.1_RC1.json
OpenAPI: 3.1.0 | info.version: 1.1-rc1
This is a REVIEW candidate schema, not an approved integration baseline.
This validates JSON Schema shape only; it does not establish runtime/security evidence.
"""

import json
import sys
from pathlib import Path

try:
    from jsonschema import Draft202012Validator, FormatChecker
except ImportError:
    raise SystemExit("Missing dependency: install with `python3 -m pip install --user jsonschema`")

# Exact component schemas copied from the OpenAPI file inside the Lite Pack ZIP.
SCHEMAS = {
    "JudgeRequest": {
        "type": "object",
        "properties": {
            "schema_version": {
                "const": "1.1"
            },
            "job_id": {
                "type": "string",
                "format": "uuid"
            },
            "generation": {
                "type": "integer",
                "minimum": 1
            },
            "fencing_token": {
                "type": "string",
                "pattern": "^[0-9]+$"
            },
            "submission_id": {
                "type": "string",
                "format": "uuid"
            },
            "source_sha256": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
            },
            "language": {
                "type": "string",
                "enum": [
                    "cpp",
                    "python"
                ]
            },
            "source_code": {
                "type": "string",
                "maxLength": 262144
            },
            "test_set_hash": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
            },
            "resource_profile": {
                "type": "string",
                "enum": [
                    "cpp-v1",
                    "python-v1"
                ]
            },
            "test_cases": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "test_case_id": {
                            "type": "string",
                            "format": "uuid"
                        },
                        "input": {
                            "type": "string",
                            "maxLength": 65536
                        },
                        "expected_output": {
                            "type": "string",
                            "maxLength": 65536
                        },
                        "weight": {
                            "const": "1.00"
                        }
                    },
                    "required": [
                        "test_case_id",
                        "input",
                        "expected_output",
                        "weight"
                    ],
                    "additionalProperties": False
                },
                "minItems": 1,
                "maxItems": 30
            },
            "deployment_epoch": {
                "type": "string",
                "format": "uuid"
            }
        },
        "required": [
            "schema_version",
            "job_id",
            "generation",
            "fencing_token",
            "submission_id",
            "source_sha256",
            "language",
            "source_code",
            "test_set_hash",
            "resource_profile",
            "test_cases",
            "deployment_epoch"
        ],
        "additionalProperties": False
    },
    "JudgeResponse": {
        "type": "object",
        "properties": {
            "success": {
                "const": True
            },
            "data": {
                "type": "object",
                "properties": {
                    "schema_version": {
                        "const": "1.1"
                    },
                    "job_id": {
                        "type": "string",
                        "format": "uuid"
                    },
                    "generation": {
                        "type": "integer",
                        "minimum": 1
                    },
                    "fencing_token": {
                        "type": "string",
                        "pattern": "^[0-9]+$"
                    },
                    "submission_id": {
                        "type": "string",
                        "format": "uuid"
                    },
                    "source_sha256": {
                        "type": "string",
                        "pattern": "^[a-f0-9]{64}$"
                    },
                    "test_set_hash": {
                        "type": "string",
                        "pattern": "^[a-f0-9]{64}$"
                    },
                    "compilation_status": {
                        "type": "string",
                        "enum": [
                            "SUCCESS",
                            "CE"
                        ]
                    },
                    "overall_verdict": {
                        "type": "string",
                        "enum": [
                            "AC",
                            "WA",
                            "TLE",
                            "MLE",
                            "RE",
                            "OLE",
                            "CE"
                        ]
                    },
                    "total_tests": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 30
                    },
                    "passed_tests": {
                        "type": "integer",
                        "minimum": 0
                    },
                    "passed_weight": {
                        "type": "string",
                        "pattern": "^[0-9]+(\\.[0-9]{1,2})?$"
                    },
                    "total_weight": {
                        "type": "string",
                        "pattern": "^[0-9]+(\\.[0-9]{1,2})?$"
                    },
                    "test_results": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "test_case_id": {
                                    "type": "string",
                                    "format": "uuid"
                                },
                                "verdict": {
                                    "type": "string",
                                    "enum": [
                                        "AC",
                                        "WA",
                                        "TLE",
                                        "MLE",
                                        "RE",
                                        "OLE",
                                        "NOT_RUN"
                                    ]
                                },
                                "runtime_ms": {
                                    "type": [
                                        "integer",
                                        "null"
                                    ],
                                    "minimum": 0
                                },
                                "wall_time_ms": {
                                    "type": [
                                        "integer",
                                        "null"
                                    ],
                                    "minimum": 0
                                },
                                "memory_kib": {
                                    "type": [
                                        "integer",
                                        "null"
                                    ],
                                    "minimum": 0
                                },
                                "output_truncated": {
                                    "type": "boolean"
                                }
                            },
                            "required": [
                                "test_case_id",
                                "verdict",
                                "runtime_ms",
                                "wall_time_ms",
                                "memory_kib",
                                "output_truncated"
                            ],
                            "additionalProperties": False
                        },
                        "minItems": 1,
                        "maxItems": 30
                    },
                    "resource_profile": {
                        "type": "string",
                        "enum": [
                            "cpp-v1",
                            "python-v1"
                        ]
                    },
                    "limits_json": {
                        "type": "object",
                        "description": "Actual bounded profile settings; Worker checks registry equality"
                    },
                    "judge_version": {
                        "type": "string"
                    },
                    "compiler_version": {
                        "type": "string"
                    },
                    "isolate_version": {
                        "type": "string"
                    },
                    "deployment_epoch": {
                        "type": "string",
                        "format": "uuid"
                    }
                },
                "required": [
                    "schema_version",
                    "job_id",
                    "generation",
                    "fencing_token",
                    "submission_id",
                    "source_sha256",
                    "test_set_hash",
                    "compilation_status",
                    "overall_verdict",
                    "total_tests",
                    "passed_tests",
                    "passed_weight",
                    "total_weight",
                    "test_results",
                    "resource_profile",
                    "limits_json",
                    "judge_version",
                    "compiler_version",
                    "isolate_version",
                    "deployment_epoch"
                ],
                "additionalProperties": False
            }
        },
        "required": [
            "success",
            "data"
        ],
        "additionalProperties": False
    },
    "Error": {
        "type": "object",
        "properties": {
            "success": {
                "const": False
            },
            "error": {
                "type": "object",
                "properties": {
                    "code": {
                        "type": "string"
                    },
                    "message": {
                        "type": "string",
                        "maxLength": 512
                    },
                    "retryable": {
                        "type": "boolean"
                    }
                },
                "required": [
                    "code",
                    "message",
                    "retryable"
                ],
                "additionalProperties": False
            },
            "request_id": {
                "type": "string"
            }
        },
        "required": [
            "success",
            "error",
            "request_id"
        ],
        "additionalProperties": False
    }
}

FIXTURE_DIR = Path("services/judge/tests/contract/fixtures/v1.1")
CHECKS = [
    ("JudgeRequest", "judge_request.json"),
    ("JudgeRequest", "judge_request_multi.json"),
    ("JudgeRequest", "judge_request_python.json"),
    ("JudgeResponse", "judge_response_ac.json"),
    ("JudgeResponse", "judge_response_wa.json"),
    ("JudgeResponse", "judge_response_ce.json"),
    ("JudgeResponse", "judge_response_multi.json"),
    ("JudgeResponse", "judge_response_python_ac.json"),
    ("Error", "technical_error.json"),
]


def main() -> int:
    failed = 0
    for schema_name, filename in CHECKS:
        path = FIXTURE_DIR / filename
        if not path.is_file():
            failed += 1
            print(f"FAIL: {filename}: file not found ({path})")
            continue

        try:
            instance = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            failed += 1
            print(f"FAIL: {filename}: invalid/unreadable JSON: {exc}")
            continue

        schema = SCHEMAS[schema_name]
        try:
            Draft202012Validator.check_schema(schema)
            validator = Draft202012Validator(schema, format_checker=FormatChecker())
            errors = sorted(
                validator.iter_errors(instance),
                key=lambda error: (list(map(str, error.absolute_path)), error.message),
            )
        except Exception as exc:
            failed += 1
            print(f"FAIL: {filename}: validator error: {exc}")
            continue

        if errors:
            failed += 1
            print(f"FAIL: {filename} does not match {schema_name}:")
            for error in errors:
                location = ".".join(map(str, error.absolute_path)) or "<root>"
                print(f"  - {location}: {error.message}")
        else:
            print(f"PASS: {filename} matches {schema_name}")

    passed = len(CHECKS) - failed
    print(f"\nJSON Schema validation: {passed}/{len(CHECKS)} PASS")
    if failed:
        print("Result: FAIL — fix reported fixture/schema issues before proceeding.")
        return 1
    print("Result: PASS — all fixtures conform structurally to the RC1 component schemas.")
    print("Note: semantic profile correctness and real execution are NOT validated.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

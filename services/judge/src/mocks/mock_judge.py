import re
from typing import Any
from uuid import UUID


def _validate_uuid(value: Any, field: str) -> None:
    """Kiểm tra UUID theo định dạng canonical."""
    if not isinstance(value, str):
        raise ValueError(f"{field} must be a UUID string")

    try:
        parsed = UUID(value)
    except (ValueError, AttributeError):
        raise ValueError(f"{field} must be a valid UUID")

    if str(parsed) != value.lower():
        raise ValueError(f"{field} must use canonical UUID format")


def _validate_hash(value: Any, field: str) -> None:
    """Kiểm tra SHA-256 dạng 64 ký tự hex viết thường."""
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9a-f]{64}", value
    ):
        raise ValueError(
            f"{field} must contain exactly 64 lowercase hexadecimal characters"
        )


def validate_request(request: dict[str, Any]) -> None:
    """
    Validate synthetic JudgeRequest theo các ràng buộc RC1.

    Chỉ kiểm tra dữ liệu đầu vào.
    Không đọc, biên dịch hoặc thực thi source_code.
    Không xác minh hash với nội dung source/test set vì thuật toán
    canonicalization vẫn chưa được chốt.
    """
    if not isinstance(request, dict):
        raise ValueError("request must be a JSON object")

    required_fields = {
        "schema_version",
        "job_id",
        "generation",
        "fencing_token",
        "submission_id",
        "source_sha256",
        "test_set_hash",
        "language",
        "source_code",
        "resource_profile",
        "test_cases",
        "deployment_epoch",
    }

    missing = required_fields - request.keys()
    if missing:
        raise ValueError(
            f"Missing request fields: {', '.join(sorted(missing))}"
        )

    extra = request.keys() - required_fields
    if extra:
        raise ValueError(
            f"Unexpected request fields: {', '.join(sorted(extra))}"
        )

    # Schema version
    if request["schema_version"] != "1.1":
        raise ValueError("Unsupported schema_version")

    # UUID fields
    for field in ("job_id", "submission_id", "deployment_epoch"):
        _validate_uuid(request[field], field)

    # Generation: integer >= 1 (bool is not accepted)
    generation = request["generation"]
    if (
        not isinstance(generation, int)
        or isinstance(generation, bool)
        or generation < 1
    ):
        raise ValueError("generation must be an integer >= 1")

    # Fencing token: numeric string
    fencing_token = request["fencing_token"]
    if not isinstance(fencing_token, str) or not re.fullmatch(
        r"[0-9]+", fencing_token
    ):
        raise ValueError("fencing_token must be a numeric string")

    # Hash format only; canonical hash calculation is not defined yet
    _validate_hash(request["source_sha256"], "source_sha256")
    _validate_hash(request["test_set_hash"], "test_set_hash")

    # Language and resource profile
    language = request["language"]
    if language not in ("cpp", "python"):
        raise ValueError("language must be 'cpp' or 'python'")

    resource_profile = request["resource_profile"]
    if resource_profile not in ("cpp-v1", "python-v1"):
        raise ValueError(
            "resource_profile must be 'cpp-v1' or 'python-v1'"
        )

    expected_profile = {
        "cpp": "cpp-v1",
        "python": "python-v1",
    }[language]

    if resource_profile != expected_profile:
        raise ValueError(
            "resource_profile does not match language"
        )

    # Source code: string, maximum 256 KiB
    source_code = request["source_code"]
    if not isinstance(source_code, str):
        raise ValueError("source_code must be a string")

    if len(source_code) > 262144:
        raise ValueError("source_code exceeds 262144 characters")

    # Test cases: 1–30 items
    test_cases = request["test_cases"]
    if not isinstance(test_cases, list):
        raise ValueError("test_cases must be an array")

    if not 1 <= len(test_cases) <= 30:
        raise ValueError("test_cases must contain 1 to 30 items")

    required_test_fields = {
        "test_case_id",
        "input",
        "expected_output",
        "weight",
    }

    seen_test_ids: set[str] = set()

    for index, test_case in enumerate(test_cases):
        prefix = f"test_cases[{index}]"

        if not isinstance(test_case, dict):
            raise ValueError(f"{prefix} must be an object")

        missing_test_fields = required_test_fields - test_case.keys()
        if missing_test_fields:
            for field in sorted(missing_test_fields):
                raise ValueError(
                    f"{prefix} is missing {field}"
                )

        extra_test_fields = test_case.keys() - required_test_fields
        if extra_test_fields:
            raise ValueError(
                f"{prefix} has unexpected fields: "
                f"{', '.join(sorted(extra_test_fields))}"
            )

        # Test case ID must be UUID
        test_case_id = test_case["test_case_id"]
        _validate_uuid(test_case_id, f"{prefix}.test_case_id")

        # Duplicate test IDs are not allowed
        normalized_id = test_case_id.lower()
        if normalized_id in seen_test_ids:
            raise ValueError(
                f"{prefix}.test_case_id is duplicated"
            )
        seen_test_ids.add(normalized_id)

        # Input and expected output: strings, maximum 65536 characters
        for field in ("input", "expected_output"):
            value = test_case[field]

            if not isinstance(value, str):
                raise ValueError(f"{prefix}.{field} must be a string")

            if len(value) > 65536:
                raise ValueError(
                    f"{prefix}.{field} exceeds 65536 characters"
                )

        # RC1 requires the exact string "1.00"
        if test_case["weight"] != "1.00":
            raise ValueError(
                f"{prefix} has an invalid weight"
            )

def create_ac_response(request: dict[str, Any]) -> dict[str, Any]:
    """
    Tạo JudgeResponse AC giả lập từ JudgeRequest synthetic.
    Không biên dịch hoặc thực thi source_code.
    """
    from decimal import Decimal

    validate_request(request)

    test_cases = request["test_cases"]

    total_weight = sum(
        (Decimal(test_case["weight"]) for test_case in test_cases),
        Decimal("0.00"),
    )

    test_results = [
        {
            "test_case_id": test_case["test_case_id"],
            "verdict": "AC",
            "runtime_ms": 2,
            "wall_time_ms": 3,
            "memory_kib": 1024,
            "output_truncated": False,
        }
        for test_case in test_cases
    ]

    data = {
        "schema_version": request["schema_version"],
        "job_id": request["job_id"],
        "generation": request["generation"],
        "fencing_token": request["fencing_token"],
        "submission_id": request["submission_id"],
        "source_sha256": request["source_sha256"],
        "test_set_hash": request["test_set_hash"],
        "compilation_status": "SUCCESS",
        "overall_verdict": "AC",
        "total_tests": len(test_cases),
        "passed_tests": len(test_cases),
        "passed_weight": f"{total_weight:.2f}",
        "total_weight": f"{total_weight:.2f}",
        "test_results": test_results,
        "resource_profile": request["resource_profile"],
        "limits_json": {},
        "judge_version": "mock-fixture-1.1",
        "compiler_version": "not-run-mock",
        "isolate_version": "not-run-mock",
        "deployment_epoch": request["deployment_epoch"],
    }

    return {
        "success": True,
        "data": data,
    }


def create_wa_response(request: dict[str, Any]) -> dict[str, Any]:
    """
    Tạo JudgeResponse WA giả lập.
    Không biên dịch hoặc thực thi source_code.
    """
    from decimal import Decimal

    validate_request(request)

    test_cases = request["test_cases"]
    test_results = []
    passed_weight = Decimal("0.00")

    for index, test_case in enumerate(test_cases):
        # Mô phỏng test đầu tiên sai, các test sau đúng.
        verdict = "WA" if index == 0 else "AC"

        if verdict == "AC":
            passed_weight += Decimal(test_case["weight"])

        test_results.append({
            "test_case_id": test_case["test_case_id"],
            "verdict": verdict,
            "runtime_ms": 2,
            "wall_time_ms": 3,
            "memory_kib": 1024,
            "output_truncated": False,
        })

    total_weight = sum(
        (Decimal(case["weight"]) for case in test_cases),
        Decimal("0.00"),
    )

    data = {
        "schema_version": request["schema_version"],
        "job_id": request["job_id"],
        "generation": request["generation"],
        "fencing_token": request["fencing_token"],
        "submission_id": request["submission_id"],
        "source_sha256": request["source_sha256"],
        "test_set_hash": request["test_set_hash"],
        "compilation_status": "SUCCESS",
        "overall_verdict": "WA",
        "total_tests": len(test_cases),
        "passed_tests": len(test_cases) - 1,
        "passed_weight": f"{passed_weight:.2f}",
        "total_weight": f"{total_weight:.2f}",
        "test_results": test_results,
        "resource_profile": request["resource_profile"],
        "limits_json": {},
        "judge_version": "mock-fixture-1.1",
        "compiler_version": "not-run-mock",
        "isolate_version": "not-run-mock",
        "deployment_epoch": request["deployment_epoch"],
    }

    return {
        "success": True,
        "data": data,
    }


def create_ce_response(request: dict[str, Any]) -> dict[str, Any]:
    """
    Tạo JudgeResponse CE giả lập.
    Không biên dịch hoặc thực thi source_code.
    """
    from decimal import Decimal

    validate_request(request)

    test_cases = request["test_cases"]

    total_weight = sum(
        (Decimal(test_case["weight"]) for test_case in test_cases),
        Decimal("0.00"),
    )

    test_results = [
        {
            "test_case_id": test_case["test_case_id"],
            "verdict": "NOT_RUN",
            "runtime_ms": None,
            "wall_time_ms": None,
            "memory_kib": None,
            "output_truncated": False,
        }
        for test_case in test_cases
    ]

    data = {
        "schema_version": request["schema_version"],
        "job_id": request["job_id"],
        "generation": request["generation"],
        "fencing_token": request["fencing_token"],
        "submission_id": request["submission_id"],
        "source_sha256": request["source_sha256"],
        "test_set_hash": request["test_set_hash"],
        "compilation_status": "CE",
        "overall_verdict": "CE",
        "total_tests": len(test_cases),
        "passed_tests": 0,
        "passed_weight": "0.00",
        "total_weight": f"{total_weight:.2f}",
        "test_results": test_results,
        "resource_profile": request["resource_profile"],
        "limits_json": {},
        "judge_version": "mock-fixture-1.1",
        "compiler_version": "not-run-mock",
        "isolate_version": "not-run-mock",
        "deployment_epoch": request["deployment_epoch"],
    }

    return {
        "success": True,
        "data": data,
    }


def create_technical_error(
    request_id: str,
) -> tuple[int, dict[str, Any]]:
    """
    Tạo lỗi kỹ thuật synthetic.
    Đây không phải verdict AC/WA/CE.
    """
    if not isinstance(request_id, str) or not request_id.strip():
        raise ValueError("request_id must be a non-empty string")

    response = {
        "success": False,
        "error": {
            "code": "JUDGE_UNAVAILABLE",
            "message": "Synthetic technical failure fixture.",
            "retryable": True,
        },
        "request_id": request_id,
    }

    return 503, response

def create_synthetic_ac_wa_response(
    request: dict[str, Any],
    verdicts: list[str],
) -> dict[str, Any]:
    """
    Tạo JudgeResponse synthetic với chuỗi AC/WA do test chỉ định.
    Không biên dịch hoặc thực thi source_code.
    """
    from decimal import Decimal

    validate_request(request)

    test_cases = request["test_cases"]

    if not isinstance(verdicts, list):
        raise ValueError("verdicts must be a list")

    if len(verdicts) != len(test_cases):
        raise ValueError("verdict count must match test case count")

    if any(verdict not in ("AC", "WA") for verdict in verdicts):
        raise ValueError("Only AC and WA are supported")

    test_results = []
    passed_weight = Decimal("0.00")

    for test_case, verdict in zip(test_cases, verdicts):
        if verdict == "AC":
            passed_weight += Decimal(test_case["weight"])

        test_results.append({
            "test_case_id": test_case["test_case_id"],
            "verdict": verdict,
            "runtime_ms": 2,
            "wall_time_ms": 3,
            "memory_kib": 1024,
            "output_truncated": False,
        })

    total_weight = sum(
        (Decimal(case["weight"]) for case in test_cases),
        Decimal("0.00"),
    )

    passed_tests = verdicts.count("AC")
    overall_verdict = "AC" if passed_tests == len(test_cases) else "WA"

    data = {
        "schema_version": request["schema_version"],
        "job_id": request["job_id"],
        "generation": request["generation"],
        "fencing_token": request["fencing_token"],
        "submission_id": request["submission_id"],
        "source_sha256": request["source_sha256"],
        "test_set_hash": request["test_set_hash"],
        "compilation_status": "SUCCESS",
        "overall_verdict": overall_verdict,
        "total_tests": len(test_cases),
        "passed_tests": passed_tests,
        "passed_weight": f"{passed_weight:.2f}",
        "total_weight": f"{total_weight:.2f}",
        "test_results": test_results,
        "resource_profile": request["resource_profile"],
        "limits_json": {},
        "judge_version": "mock-fixture-1.1",
        "compiler_version": "not-run-mock",
        "isolate_version": "not-run-mock",
        "deployment_epoch": request["deployment_epoch"],
    }

    return {
        "success": True,
        "data": data,
    }

"""Synthetic Native Judge HTTP smoke test."""

import hashlib
import json
import sys

from pathlib import Path
from uuid import uuid4
from urllib.request import Request, urlopen
from urllib.error import HTTPError

BASE = "http://127.0.0.1:18080"


def main():
    sys.path.insert(0, "/opt/judge-native-mvp")

    from api.contract import RC1Contract
    from sandbox.environment_verifier import EnvironmentVerifier
    from sandbox.quota_reader import read_quota_evidence

    key = Path(
        "/etc/judge-native/test-api-key"
    ).read_text().strip()

    contract = RC1Contract(
        "/etc/judge-native/rc1.json"
    )

    def http(path, payload=None, authenticated=True):
        headers = {
            "Content-Type": "application/json",
            "X-Request-ID": str(uuid4()),
        }

        if authenticated:
            headers["X-Internal-API-Key"] = key

        request = Request(
            BASE + path,
            data=(
                None if payload is None
                else json.dumps(payload).encode()
            ),
            headers=headers,
        )

        try:
            with urlopen(request, timeout=30) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            return error.code, json.load(error)

    for endpoint in ("/health/live", "/health/ready"):
        status, body = http(endpoint)
        assert status == 200
        contract.validate("Health", body)
        print(f"PASS: {endpoint}")

    sources = {
        "cpp": (
            "#include <iostream>\n"
            "int main() { int n; std::cin >> n;"
            "std::cout << n; }\n"
        ),
        "python": "print(input())\n",
    }

    for language, source in sources.items():
        cases = [
            {
                "test_case_id": str(uuid4()),
                "input": value,
                "expected_output": value,
                "weight": "1.00",
            }
            for value in ("42", "123", "999")
        ]

        payload = {
            "schema_version": "1.1",
            "job_id": str(uuid4()),
            "generation": 1,
            "fencing_token": "1",
            "submission_id": str(uuid4()),
            "deployment_epoch": str(uuid4()),
            "language": language,
            "source_code": source,
            "source_sha256": hashlib.sha256(
                source.encode()
            ).hexdigest(),
            "test_set_hash": hashlib.sha256(
                json.dumps(
                    cases,
                    sort_keys=True,
                    separators=(",", ":"),
                ).encode()
            ).hexdigest(),
            "resource_profile": f"{language}-v1",
            "test_cases": cases,
        }

        status, body = http(
            "/internal/v1/judge", payload
        )

        assert status == 200
        contract.validate("JudgeResponse", body)

        data = body["data"]

        assert data["overall_verdict"] == "AC"
        assert data["passed_tests"] == 3
        assert data["total_tests"] == 3

        for field in (
            "job_id",
            "submission_id",
            "generation",
            "fencing_token",
            "deployment_epoch",
            "source_sha256",
            "test_set_hash",
        ):
            assert data[field] == payload[field]

        assert [
            result["test_case_id"]
            for result in data["test_results"]
        ] == [
            case["test_case_id"]
            for case in cases
        ]

        print(f"PASS: {language} multi-test AC")

        status, body = http(
            "/internal/v1/judge",
            payload,
            authenticated=False,
        )

        assert status == 401
        contract.validate("Error", body)
        assert "data" not in body

        print(f"PASS: {language} unauthorized rejected")

        payload["source_sha256"] = "0" * 64

        status, body = http(
            "/internal/v1/judge", payload
        )

        assert status == 422
        contract.validate("Error", body)
        assert "data" not in body

        print(f"PASS: {language} invalid hash rejected")

        assert EnvironmentVerifier().verify_clean() is True
        assert read_quota_evidence().is_empty()

    print("PASS: Runtime clean and quota empty")
    print("PASS: Native Judge synthetic smoke test")


if __name__ == "__main__":
    main()

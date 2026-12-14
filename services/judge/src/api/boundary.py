"""Contract-validated local synthetic integration boundary."""

from typing import Any

from api.contract import RC1Contract, ContractValidationError
from api.integration import judge_mock, static_analyze


COMMON_IDENTITY_FIELDS = (
    "schema_version",
    "job_id",
    "generation",
    "fencing_token",
    "submission_id",
    "source_sha256",
    "deployment_epoch",
)

JUDGE_IDENTITY_FIELDS = COMMON_IDENTITY_FIELDS + (
    "test_set_hash",
    "resource_profile",
)


class ResponseContractError(RuntimeError):
    """Service produced an invalid or mismatched response."""


def _validate_identity(
    request: dict[str, Any],
    data: dict[str, Any],
    fields: tuple[str, ...],
) -> None:
    """Reject response identity mismatches."""

    for field in fields:
        if data[field] != request[field]:
            raise ResponseContractError(
                "Response identity mismatch: " + field
            )


def _validate_judge_semantics(
    request: dict[str, Any],
    response: dict[str, Any],
) -> None:
    """Validate Judge response against its request."""

    data = response["data"]

    _validate_identity(
        request,
        data,
        JUDGE_IDENTITY_FIELDS,
    )

    expected_ids = [
        item["test_case_id"]
        for item in request["test_cases"]
    ]

    actual_ids = [
        item["test_case_id"]
        for item in data["test_results"]
    ]

    if data["total_tests"] != len(expected_ids):
        raise ResponseContractError(
            "Judge total test count mismatch"
        )

    if len(actual_ids) != len(expected_ids):
        raise ResponseContractError(
            "Judge result count mismatch"
        )

    if actual_ids != expected_ids:
        raise ResponseContractError(
            "Judge test identity or order mismatch"
        )


def _validate_static_semantics(
    request: dict[str, Any],
    response: dict[str, Any],
) -> None:
    """Validate Static response against its request."""

    _validate_identity(
        request,
        response["data"],
        COMMON_IDENTITY_FIELDS,
    )


class LocalIntegration:
    """Validate requests and responses around local handlers."""

    def __init__(self, contract: RC1Contract):
        self._contract = contract

    def _validate_response(
        self,
        schema_name: str,
        response: dict[str, Any],
    ) -> dict[str, Any]:
        try:
            self._contract.validate(
                schema_name,
                response,
            )
        except ContractValidationError:
            raise ResponseContractError(
                "Service response validation failed"
            ) from None

        return response

    def judge(
        self,
        request: dict[str, Any],
        *,
        verdict: str,
    ) -> dict[str, Any]:
        self._contract.validate(
            "JudgeRequest",
            request,
        )

        response = judge_mock(
            request,
            verdict=verdict,
        )

        self._validate_response(
            "JudgeResponse",
            response,
        )

        _validate_judge_semantics(
            request,
            response,
        )

        return response

    def static(
        self,
        request: dict[str, Any],
    ) -> dict[str, Any]:
        self._contract.validate(
            "StaticRequest",
            request,
        )

        response = static_analyze(request)

        self._validate_response(
            "StaticResponse",
            response,
        )

        _validate_static_semantics(
            request,
            response,
        )

        return response

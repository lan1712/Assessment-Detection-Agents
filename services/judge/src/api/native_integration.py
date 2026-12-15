"""RC1 boundary for an explicitly configured native runner."""

from api.boundary import (
    LocalIntegration,
    _validate_judge_semantics,
)

from api.integration import (
    JudgeTechnicalError as HTTPJudgeTechnicalError,
)

from execution.verdict import (
    JudgeTechnicalError as ExecutionTechnicalError,
)


class NativeIntegration(LocalIntegration):
    def __init__(
        self,
        *,
        contract,
        runner,
        readiness_check,
    ):
        super().__init__(contract)

        if not callable(getattr(runner, "judge", None)):
            raise ValueError("Native runner required")

        if not callable(readiness_check):
            raise ValueError("Readiness check required")

        self._runner = runner
        self._readiness_check = readiness_check

    def is_ready(self):
        try:
            return (
                self._runner.is_ready(
                    self._readiness_check
                ) is True
            )
        except Exception:
            return False

    def judge(self, request, *, verdict=None):
        self._contract.validate(
            "JudgeRequest",
            request,
        )

        try:
            response = self._runner.judge(
                request,
                readiness_check=self._readiness_check,
            )
        except ExecutionTechnicalError as exc:
            raise HTTPJudgeTechnicalError(
                "Native Judge unavailable",
                retryable=exc.retryable,
            ) from None

        self._validate_response(
            "JudgeResponse",
            response,
        )

        _validate_judge_semantics(
            request,
            response,
        )

        return response

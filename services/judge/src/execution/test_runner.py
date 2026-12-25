"""Submission-level Judge orchestration.

Requires an explicitly supplied sandbox backend factory.
Never executes source code directly or falls back to mock.
"""

from dataclasses import asdict
from decimal import Decimal
from threading import Lock
from time import monotonic

from api.integration import (
    RequestValidationError,
    _validate_source,
)

from mocks.mock_judge import validate_request

from execution.aggregation import aggregate_verdicts

from execution.models import (
    ExecutionResult,
    PreparationResult,
    PreparationStatus,
)

from execution.verdict import (
    JudgeTechnicalError,
    classify_execution,
)

from sandbox.resource_profiles import get_resource_profile


_IDENTITY_FIELDS = (
    "schema_version",
    "job_id",
    "generation",
    "fencing_token",
    "submission_id",
    "source_sha256",
    "test_set_hash",
    "resource_profile",
    "deployment_epoch",
)


def _validate_request(request):
    try:
        validate_request(request)
        _validate_source(request)

        for case in request["test_cases"]:
            for field in ("input", "expected_output"):
                if len(
                    case[field].encode("utf-8")
                ) > 65536:
                    raise ValueError(
                        "Test data exceeds byte limit"
                    )

    except (ValueError, TypeError, UnicodeError):
        raise RequestValidationError(
            "Invalid Judge request"
        ) from None


class SubmissionDeadlineError(JudgeTechnicalError):
    """Submission exceeded its execution budget."""


class TestRunner:
    __test__ = False

    def __init__(
        self,
        *,
        backend_factory,
        judge_version,
        compiler_versions,
        isolate_version,
    ):
        if not callable(backend_factory):
            raise ValueError(
                "Sandbox backend factory required"
            )

        if set(compiler_versions) != {"cpp", "python"}:
            raise ValueError(
                "Compiler versions required"
            )

        versions = (
            judge_version,
            isolate_version,
            *compiler_versions.values(),
        )

        if any(
            type(value) is not str
            or not value.strip()
            or len(value) > 256
            for value in versions
        ):
            raise ValueError(
                "Invalid runtime version metadata"
            )

        self._backend_factory = backend_factory
        self._judge_version = judge_version
        self._compiler_versions = dict(
            compiler_versions
        )
        self._isolate_version = isolate_version

        self._lock = Lock()
        self._blocked = False

    def is_ready(self, readiness_check):
        if not self._lock.acquire(blocking=False):
            return False

        try:
            return (
                not self._blocked
                and readiness_check() is True
            )
        except Exception:
            return False
        finally:
            self._lock.release()

    def judge(self, request, *, readiness_check=None):
        _validate_request(request)

        if not self._lock.acquire(blocking=False):
            raise JudgeTechnicalError(
                "Judge is busy",
                retryable=True,
            )

        try:
            if self._blocked:
                raise JudgeTechnicalError(
                    "Judge is quarantined"
                )

            if readiness_check is not None:
                try:
                    ready = readiness_check() is True
                except Exception:
                    ready = False

                if not ready:
                    raise JudgeTechnicalError(
                        "Judge is unavailable"
                    )

            profile = get_resource_profile(
                request["language"],
                request["resource_profile"],
            )
            cases = request["test_cases"]

            budget = (
                profile.prepare.wall_seconds
                + len(cases) * profile.run.wall_seconds
                + (len(cases) + 1) * 15
                + 10
            )

            deadline = monotonic() + budget

            try:
                backend = self._backend_factory()
            except Exception:
                raise JudgeTechnicalError(
                    "Sandbox unavailable"
                ) from None

            try:
                response = self._execute(
                    backend, request, deadline=deadline
                )

            except SubmissionDeadlineError:
                raise

            except Exception:
                raise JudgeTechnicalError(
                    "Judge execution failed"
                ) from None

            finally:
                try:
                    backend.cleanup()
                except BaseException:
                    self._blocked = True

                    raise JudgeTechnicalError(
                        "Sandbox cleanup failed"
                    ) from None

            if monotonic() >= deadline:
                raise SubmissionDeadlineError(
                    "Submission deadline exceeded"
                )

            return response

        finally:
            self._lock.release()

    def run_code(self, request, *, readiness_check):
        """One interactive run, using the same exclusive lifecycle as Submit."""
        from execution.models import ExecutionStatus
        from execution.runs import validate_run_code

        request = validate_run_code(request)
        profile = get_resource_profile(
            request["language"], request["language"] + "-v1"
        )

        if not self._lock.acquire(blocking=False):
            raise JudgeTechnicalError("Judge is busy", retryable=True)

        try:
            if self._blocked or readiness_check() is not True:
                raise JudgeTechnicalError("Judge is unavailable")

            deadline = monotonic() + (
                profile.prepare.wall_seconds + profile.run.wall_seconds + 40
            )

            def check_deadline():
                if monotonic() >= deadline:
                    raise SubmissionDeadlineError("Run deadline exceeded")

            try:
                backend = self._backend_factory()
            except Exception:
                raise JudgeTechnicalError("Sandbox unavailable") from None

            try:
                check_deadline()
                preparation = backend.prepare(
                    language=request["language"],
                    source_code=request["source_code"],
                    resource_profile=profile.name,
                )
                check_deadline()
                if not isinstance(preparation, PreparationResult):
                    raise JudgeTechnicalError("Invalid preparation evidence")

                if preparation.status is PreparationStatus.COMPILE_ERROR:
                    result = {"status": "FAILED", "error_code": "COMPILE_ERROR"}
                elif preparation.status is PreparationStatus.SUCCESS:
                    execution = backend.run(input_data=request["input"])
                    check_deadline()
                    if not isinstance(execution, ExecutionResult):
                        raise JudgeTechnicalError("Invalid execution evidence")
                    if execution.status is ExecutionStatus.TECHNICAL_ERROR:
                        raise JudgeTechnicalError("Execution unavailable")
                    if execution.status is ExecutionStatus.SUCCESS:
                        if (
                            execution.output_truncated
                            or len(execution.stdout.encode("utf-8")) > 65536
                        ):
                            result = {"status": "FAILED", "error_code": "RESOURCE_LIMIT"}
                        else:
                            result = {"status": "DONE", "output": execution.stdout}
                    else:
                        code = {
                            ExecutionStatus.RUNTIME_ERROR: "RUNTIME_ERROR",
                            ExecutionStatus.TIME_LIMIT: "TIME_LIMIT",
                            ExecutionStatus.MEMORY_LIMIT: "RESOURCE_LIMIT",
                            ExecutionStatus.OUTPUT_LIMIT: "RESOURCE_LIMIT",
                        }.get(execution.status)
                        if code is None:
                            raise JudgeTechnicalError("Execution unavailable")
                        result = {"status": "FAILED", "error_code": code}
                else:
                    raise JudgeTechnicalError("Preparation unavailable")
            except JudgeTechnicalError:
                raise
            except Exception:
                raise JudgeTechnicalError("Run execution failed") from None
            finally:
                try:
                    backend.cleanup()
                except BaseException:
                    self._blocked = True
                    raise JudgeTechnicalError("Sandbox cleanup failed") from None

            check_deadline()
            return result
        except JudgeTechnicalError:
            raise
        except Exception:
            raise JudgeTechnicalError("Judge unavailable") from None
        finally:
            self._lock.release()

    def run_test(self, request, *, readiness_check):
        """Run only the Worker-provided public case set with shared lifecycle."""
        from execution.models import ExecutionStatus
        from execution.runs import validate_run_test

        request = validate_run_test(request)
        profile = get_resource_profile(
            request["language"], request["language"] + "-v1"
        )
        cases = request["test_cases"]

        if not self._lock.acquire(blocking=False):
            raise JudgeTechnicalError("Judge is busy", retryable=True)

        try:
            if self._blocked or readiness_check() is not True:
                raise JudgeTechnicalError("Judge is unavailable")

            deadline = monotonic() + (
                profile.prepare.wall_seconds
                + len(cases) * profile.run.wall_seconds
                + (len(cases) + 1) * 15
                + 10
            )

            def check_deadline():
                if monotonic() >= deadline:
                    raise SubmissionDeadlineError("Run deadline exceeded")

            try:
                backend = self._backend_factory()
            except Exception:
                raise JudgeTechnicalError("Sandbox unavailable") from None

            try:
                check_deadline()
                preparation = backend.prepare(
                    language=request["language"],
                    source_code=request["source_code"],
                    resource_profile=profile.name,
                )
                check_deadline()
                if not isinstance(preparation, PreparationResult):
                    raise JudgeTechnicalError("Invalid preparation evidence")

                if preparation.status is PreparationStatus.COMPILE_ERROR:
                    result = {"status": "FAILED", "error_code": "COMPILE_ERROR"}
                elif preparation.status is PreparationStatus.SUCCESS:
                    results = []
                    result = None
                    for case in cases:
                        check_deadline()
                        execution = backend.run(input_data=case["input"])
                        check_deadline()
                        if not isinstance(execution, ExecutionResult):
                            raise JudgeTechnicalError("Invalid execution evidence")

                        verdict = classify_execution(
                            execution, expected_output=case["expected_output"]
                        ).value
                        if (
                            execution.status is ExecutionStatus.SUCCESS
                            and len(execution.stdout.encode("utf-8")) > 65536
                        ):
                            result = {"status": "FAILED", "error_code": "RESOURCE_LIMIT"}
                            break
                        if verdict not in ("AC", "WA"):
                            code = {
                                "TLE": "TIME_LIMIT",
                                "RE": "RUNTIME_ERROR",
                                "MLE": "RESOURCE_LIMIT",
                                "OLE": "RESOURCE_LIMIT",
                            }.get(verdict)
                            if code is None:
                                raise JudgeTechnicalError("Execution unavailable")
                            result = {"status": "FAILED", "error_code": code}
                            break
                        results.append({
                            "test_case_id": case["test_case_id"],
                            "verdict": verdict,
                        })

                    if result is None:
                        result = {
                            "status": "DONE",
                            "passed": sum(item["verdict"] == "AC" for item in results),
                            "total": len(cases),
                            "test_results": results,
                        }
                else:
                    raise JudgeTechnicalError("Preparation unavailable")
            except JudgeTechnicalError:
                raise
            except Exception:
                raise JudgeTechnicalError("Run execution failed") from None
            finally:
                try:
                    backend.cleanup()
                except BaseException:
                    self._blocked = True
                    raise JudgeTechnicalError("Sandbox cleanup failed") from None

            check_deadline()
            return result
        except JudgeTechnicalError:
            raise
        except Exception:
            raise JudgeTechnicalError("Judge unavailable") from None
        finally:
            self._lock.release()

    def _execute(self, backend, request, *, deadline):
        language = request["language"]

        profile = get_resource_profile(
            language,
            request["resource_profile"],
        )

        cases = request["test_cases"]

        def check_deadline():
            if monotonic() >= deadline:
                raise SubmissionDeadlineError(
                    "Submission deadline exceeded"
                )

        weights = [
            Decimal(case["weight"])
            for case in cases
        ]

        check_deadline()

        preparation = backend.prepare(
            language=language,
            source_code=request["source_code"],
            resource_profile=profile.name,
        )

        check_deadline()

        if not isinstance(
            preparation, PreparationResult
        ):
            raise JudgeTechnicalError(
                "Invalid preparation evidence"
            )

        results = []

        if (
            preparation.status
            is PreparationStatus.COMPILE_ERROR
        ):
            compilation_status = "CE"
            overall = "CE"
            passed_tests = 0
            passed_weight = Decimal("0.00")
            total_weight = sum(
                weights, Decimal("0.00")
            )

            results = [
                {
                    "test_case_id": case["test_case_id"],
                    "verdict": "NOT_RUN",
                    "runtime_ms": None,
                    "wall_time_ms": None,
                    "memory_kib": None,
                    "output_truncated": False,
                }
                for case in cases
            ]

        elif (
            preparation.status
            is PreparationStatus.SUCCESS
        ):
            compilation_status = "SUCCESS"
            verdicts = []

            for case in cases:
                check_deadline()

                execution = backend.run(
                    input_data=case["input"]
                )

                check_deadline()

                if not isinstance(
                    execution, ExecutionResult
                ):
                    raise JudgeTechnicalError(
                        "Invalid execution evidence"
                    )

                verdict = classify_execution(
                    execution,
                    expected_output=case[
                        "expected_output"
                    ],
                )

                verdicts.append(verdict)

                results.append({
                    "test_case_id": case[
                        "test_case_id"
                    ],
                    "verdict": verdict.value,
                    "runtime_ms": execution.runtime_ms,
                    "wall_time_ms": execution.wall_time_ms,
                    "memory_kib": execution.memory_kib,
                    "output_truncated": (
                        execution.output_truncated
                    ),
                })

            summary = aggregate_verdicts(
                verdicts=verdicts,
                weights=weights,
            )

            overall = summary.overall_verdict.value
            passed_tests = summary.passed_tests
            passed_weight = summary.passed_weight
            total_weight = summary.total_weight

        else:
            raise JudgeTechnicalError(
                "Preparation unavailable"
            )

        data = {
            field: request[field]
            for field in _IDENTITY_FIELDS
        }

        data.update({
            "compilation_status": compilation_status,
            "overall_verdict": overall,
            "total_tests": len(cases),
            "passed_tests": passed_tests,
            "passed_weight": f"{passed_weight:.2f}",
            "total_weight": f"{total_weight:.2f}",
            "test_results": results,
            "limits_json": {
                "prepare": asdict(profile.prepare),
                "run": asdict(profile.run),
            },
            "judge_version": self._judge_version,
            "compiler_version": (
                self._compiler_versions[language]
            ),
            "isolate_version": self._isolate_version,
        })

        return {
            "success": True,
            "data": data,
        }

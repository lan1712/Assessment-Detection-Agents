"""Synthetic RUN_TEST tests. No native or host execution."""

import pytest

from execution.test_runner import TestRunner
from execution.runs import RunStore
from execution.models import (
    ExecutionResult,
    ExecutionStatus,
    PreparationResult,
    PreparationStatus,
)

RUN_ID = "47ca846c-4e53-4109-b092-25666577dda7"

CASE_1 = "d7a2a755-bece-4a35-8622-31e287597696"
CASE_2 = "8abb7058-9471-46ac-a266-9230dfa9c852"


def payload(language="python"):
    return {
        "run_id": RUN_ID,
        "mode": "RUN_TEST",
        "language": language,
        "source_code": "synthetic source marker",
        "test_cases": [
            {
                "test_case_id": CASE_1,
                "input": "2 3\n",
                "expected_output": "5\n",
            },
            {
                "test_case_id": CASE_2,
                "input": "4 4\n",
                "expected_output": "8\n",
            },
        ],
    }


class FakeSandbox:

    def __init__(self, cleanup_fails=False):
        self.calls = []
        self.cleanup_fails = cleanup_fails

    def prepare(self, **kwargs):
        self.calls.append("prepare")
        return PreparationResult(
            PreparationStatus.SUCCESS
        )

    def run(self, **kwargs):
        self.calls.append("run")

        return ExecutionResult(
            ExecutionStatus.SUCCESS,
            "5\n",
            1,
            1,
            1,
        )

    def cleanup(self):
        self.calls.append("cleanup")

        if self.cleanup_fails:
            raise RuntimeError("synthetic cleanup failure")


def make_runner(fake):
    return TestRunner(
        backend_factory=lambda: fake,
        judge_version="synthetic",
        compiler_versions={
            "cpp": "synthetic",
            "python": "synthetic",
        },
        isolate_version="synthetic",
    )


def test_run_test_contract_present():
    assert callable(
        getattr(TestRunner, "run_test", None)
    ), "MISSING_RUN_TEST"


@pytest.mark.parametrize("language", ["python", "cpp"])
def test_public_case_results(language):

    fake = FakeSandbox()

    store = RunStore(
        runner=make_runner(fake),
        readiness_check=lambda: True,
    )

    status, result = store.submit(payload(language))

    assert status == 200
    assert result == {
        "run_id": RUN_ID,
        "mode": "RUN_TEST",
        "status": "DONE",
        "passed": 1,
        "total": 2,
        "test_results": [
            {"test_case_id": CASE_1, "verdict": "AC"},
            {"test_case_id": CASE_2, "verdict": "WA"},
        ],
    }

    assert fake.calls == [
        "prepare", "run", "run", "cleanup"
    ]

    assert store.get(RUN_ID) == (status, result)


def test_duplicate_run_not_executed_twice():

    fake = FakeSandbox()

    store = RunStore(
        runner=make_runner(fake),
        readiness_check=lambda: True,
    )

    first = store.submit(payload())

    assert first[0] == 200
    assert store.submit(payload()) == first

    assert fake.calls == [
        "prepare", "run", "run", "cleanup"
    ]

    changed = payload()
    changed["test_cases"][0]["input"] = "9 9\n"

    assert store.submit(changed)[0] == 409


def test_no_official_submission_fields():

    from execution.runs import validate_run_test

    for field in ("submission_id", "job_id", "evaluation_id"):
        request = payload()
        request[field] = "synthetic"

        with pytest.raises(ValueError):
            validate_run_test(request)


def test_reject_duplicate_test_case_ids():

    from execution.runs import validate_run_test

    request = payload()
    request["test_cases"][1]["test_case_id"] = CASE_1

    with pytest.raises(ValueError):
        validate_run_test(request)


def test_reject_empty_public_cases():

    from execution.runs import validate_run_test

    request = payload()
    request["test_cases"] = []

    with pytest.raises(ValueError):
        validate_run_test(request)


def test_cleanup_failure_is_infrastructure_error():

    fake = FakeSandbox(cleanup_fails=True)
    runner = make_runner(fake)

    store = RunStore(
        runner=runner,
        readiness_check=lambda: True,
    )

    assert store.submit(payload()) == (
        503,
        {"error_code": "JUDGE_UNAVAILABLE"},
    )

    assert not runner.is_ready(lambda: True)

    assert store.submit(payload())[0] == 503

    assert fake.calls.count("cleanup") == 1


@pytest.mark.parametrize("mutation", [
    "hidden_flag", "bad_id", "too_many", "oversized_input",
    "oversized_expected", "oversized_source", "unsupported_language",
])
def test_strict_validation(mutation):
    from execution.runs import validate_run_test
    from uuid import UUID

    req = payload()
    if mutation == "hidden_flag":
        req["test_cases"][0]["is_hidden"] = True
    elif mutation == "bad_id":
        req["test_cases"][0]["test_case_id"] = "invalid"
    elif mutation == "too_many":
        req["test_cases"] = [
            {"test_case_id": str(UUID(int=i + 1)), "input": "", "expected_output": ""}
            for i in range(31)
        ]
    elif mutation == "oversized_input":
        req["test_cases"][0]["input"] = "x" * 65537
    elif mutation == "oversized_expected":
        req["test_cases"][0]["expected_output"] = "x" * 65537
    elif mutation == "oversized_source":
        req["source_code"] = "x" * 262145
    else:
        req["language"] = "unsupported"

    with pytest.raises(ValueError):
        validate_run_test(req)


@pytest.mark.parametrize("status,code", [
    (ExecutionStatus.TIME_LIMIT, "TIME_LIMIT"),
    (ExecutionStatus.RUNTIME_ERROR, "RUNTIME_ERROR"),
    (ExecutionStatus.MEMORY_LIMIT, "RESOURCE_LIMIT"),
    (ExecutionStatus.OUTPUT_LIMIT, "RESOURCE_LIMIT"),
])
def test_public_failure_cleanup(status, code):
    fake = FakeSandbox()

    def fail(**kwargs):
        fake.calls.append("run")
        return ExecutionResult(status, "sensitive-output-marker", 1, 1, 1)

    fake.run = fail
    store = RunStore(runner=make_runner(fake), readiness_check=lambda: True)

    expected = (200, {
        "run_id": RUN_ID, "mode": "RUN_TEST",
        "status": "FAILED", "error_code": code,
    })
    assert store.submit(payload()) == expected
    assert store.get(RUN_ID) == expected
    assert store.submit(payload()) == expected
    assert fake.calls == ["prepare", "run", "cleanup"]


def test_compile_error_cleanup():
    fake = FakeSandbox()
    def fail(**kwargs):
        fake.calls.append("prepare")
        return PreparationResult(PreparationStatus.COMPILE_ERROR)

    fake.prepare = fail
    store = RunStore(runner=make_runner(fake), readiness_check=lambda: True)
    assert store.submit(payload()) == (200, {
        "run_id": RUN_ID, "mode": "RUN_TEST",
        "status": "FAILED", "error_code": "COMPILE_ERROR",
    })
    assert fake.calls == ["prepare", "cleanup"]


def test_deadline_cleanup(monkeypatch):
    import importlib
    mod = importlib.import_module("execution.test_runner")
    fake = FakeSandbox()
    now = [0]
    monkeypatch.setattr(mod, "monotonic", lambda: now[0])
    original = fake.run

    def slow(**kwargs):
        result = original(**kwargs)
        now[0] = 10000
        return result

    fake.run = slow
    store = RunStore(runner=make_runner(fake), readiness_check=lambda: True)
    assert store.submit(payload()) == (503, {"error_code": "JUDGE_UNAVAILABLE"})
    assert store.submit(payload())[0] == 503
    assert fake.calls == ["prepare", "run", "cleanup"]


def test_readiness_fail_closed():
    fake = FakeSandbox()
    store = RunStore(runner=make_runner(fake), readiness_check=lambda: False)
    assert store.submit(payload()) == (503, {"error_code": "JUDGE_UNAVAILABLE"})
    assert store.submit(payload())[0] == 503
    assert fake.calls == []


def test_concurrent_run_test_and_cross_mode_conflict():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    fake = FakeSandbox()
    runner = make_runner(fake)
    store = RunStore(runner=runner, readiness_check=lambda: True)
    entered, release = Event(), Event()
    original = fake.run

    def slow(**kwargs):
        entered.set()
        assert release.wait(5)
        return original(**kwargs)

    fake.run = slow

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(store.submit, payload())
        try:
            assert entered.wait(5)
            assert store.submit(payload())[0] == 202
            assert store.get(RUN_ID)[1]["status"] == "PROCESSING"
            code = {"run_id": RUN_ID, "mode": "RUN_CODE", "language": "python",
                    "source_code": "synthetic", "input": "2 3"}
            assert store.submit(code)[0] == 409
            assert not runner.is_ready(lambda: True)
        finally:
            release.set()
        result = first.result(timeout=5)

    assert result[0] == 200
    assert store.submit(payload()) == result
    assert fake.calls == ["prepare", "run", "run", "cleanup"]


def test_result_cache_defensive_copy():
    fake = FakeSandbox()
    store = RunStore(runner=make_runner(fake), readiness_check=lambda: True)
    status, result = store.submit(payload())
    assert status == 200
    result["test_results"][0]["verdict"] = "WA"
    assert store.get(RUN_ID)[1]["test_results"][0]["verdict"] == "AC"


def test_reject_malformed_or_leaking_runner_result():
    fake = FakeSandbox()
    runner = make_runner(fake)
    original = runner.run_test

    def leak(request, *, readiness_check):
        result = original(request, readiness_check=readiness_check)
        result["test_results"][0]["expected_output"] = "sensitive"
        return result

    runner.run_test = leak
    store = RunStore(runner=runner, readiness_check=lambda: True)
    assert store.submit(payload()) == (503, {"error_code": "JUDGE_UNAVAILABLE"})
    assert store.get(RUN_ID) == (503, {"error_code": "JUDGE_UNAVAILABLE"})
    assert fake.calls.count("cleanup") == 1

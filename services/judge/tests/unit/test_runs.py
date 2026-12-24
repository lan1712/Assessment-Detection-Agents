"""Synthetic only: no compiler, Isolate, subprocess or host source execution."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest

from execution.models import (
    ExecutionResult, ExecutionStatus, PreparationResult, PreparationStatus,
)
from execution.test_runner import TestRunner
from execution.verdict import JudgeTechnicalError


RUN_ID = "31a261c6-f64c-4f20-9582-5df6479252ed"


def payload(language="python"):
    return {"run_id": RUN_ID, "mode": "RUN_CODE", "language": language,
            "source_code": "synthetic source marker", "input": "2 3"}


class Fake:
    def __init__(self, status=ExecutionStatus.SUCCESS, output="5\n",
                 preparation=PreparationStatus.SUCCESS, cleanup_fails=False):
        self.status = status
        self.output = output
        self.preparation = preparation
        self.cleanup_fails = cleanup_fails
        self.calls = []
    def prepare(self, **kwargs):
        self.calls.append(("prepare", kwargs))
        return PreparationResult(self.preparation)
    def run(self, **kwargs):
        self.calls.append(("run", kwargs))
        return ExecutionResult(self.status, self.output, 1, 1, 1)
    def cleanup(self):
        self.calls.append(("cleanup", {}))
        if self.cleanup_fails:
            raise RuntimeError("synthetic cleanup error")


def runner(fake):
    return TestRunner(backend_factory=lambda: fake, judge_version="synthetic",
                      compiler_versions={"cpp": "synthetic", "python": "synthetic"},
                      isolate_version="synthetic")


def test_run_code_contract_present():
    assert callable(getattr(TestRunner, "run_code", None)), "MISSING_RUN_CODE"


@pytest.mark.parametrize("language", ["cpp", "python"])
def test_raw_output_and_cleanup(language):
    fake = Fake()
    assert runner(fake).run_code(payload(language), readiness_check=lambda: True) == {
        "status": "DONE", "output": "5\n"
    }
    assert fake.calls[0][1]["resource_profile"] == language + "-v1"
    assert fake.calls[1][1] == {"input_data": "2 3"}
    assert [x[0] for x in fake.calls] == ["prepare", "run", "cleanup"]


@pytest.mark.parametrize("status,code", [
    (ExecutionStatus.TIME_LIMIT, "TIME_LIMIT"),
    (ExecutionStatus.RUNTIME_ERROR, "RUNTIME_ERROR"),
    (ExecutionStatus.MEMORY_LIMIT, "RESOURCE_LIMIT"),
    (ExecutionStatus.OUTPUT_LIMIT, "RESOURCE_LIMIT"),
])
def test_public_error(status, code):
    fake = Fake(status=status, output="private marker")
    assert runner(fake).run_code(payload(), readiness_check=lambda: True) == {
        "status": "FAILED", "error_code": code
    }
    assert fake.calls[-1][0] == "cleanup"


def test_compilation_and_output_limit():
    fake = Fake(preparation=PreparationStatus.COMPILE_ERROR)
    assert runner(fake).run_code(payload(), readiness_check=lambda: True)["error_code"] == "COMPILE_ERROR"
    assert [x[0] for x in fake.calls] == ["prepare", "cleanup"]
    fake = Fake(output="x" * 65537)
    assert runner(fake).run_code(payload(), readiness_check=lambda: True)["error_code"] == "RESOURCE_LIMIT"


def test_cleanup_failure_quarantines_shared_runner():
    fake = Fake(cleanup_fails=True)
    instance = runner(fake)
    with pytest.raises(JudgeTechnicalError):
        instance.run_code(payload(), readiness_check=lambda: True)
    assert not instance.is_ready(lambda: True)
    with pytest.raises(JudgeTechnicalError):
        instance.run_code(payload(), readiness_check=lambda: True)
    assert len(fake.calls) == 3


def test_not_ready_and_invalid_payload():
    fake = Fake()
    instance = runner(fake)
    with pytest.raises(JudgeTechnicalError):
        instance.run_code(payload(), readiness_check=lambda: False)
    with pytest.raises(ValueError):
        instance.run_code({**payload(), "job_id": "not allowed"}, readiness_check=lambda: True)
    assert fake.calls == []


def test_concurrent_duplicate_and_conflict():
    from execution.runs import RunStore
    entered, release = Event(), Event()
    fake = Fake()
    instance = runner(fake)
    original = fake.run
    def blocked(**kwargs):
        entered.set()
        assert release.wait(5)
        return original(**kwargs)
    fake.run = blocked
    store = RunStore(runner=instance, readiness_check=lambda: True, capacity=1)
    with ThreadPoolExecutor(max_workers=2) as pool:
        future = pool.submit(store.submit, payload())
        try:
            assert entered.wait(5)
            assert store.submit(payload())[0] == 202
            assert store.get(RUN_ID)[1]["status"] == "PROCESSING"
            assert store.submit({**payload(), "input": "9"})[0] == 409
            assert not instance.is_ready(lambda: True)
        finally:
            release.set()
        response = future.result(timeout=5)
    assert response == (200, {"run_id": RUN_ID, "mode": "RUN_CODE", "status": "DONE", "output": "5\n"})
    assert store.get(RUN_ID) == response
    assert store.submit(payload()) == response
    assert len(fake.calls) == 3
    assert store.submit({**payload(), "run_id": "47ca846c-4e53-4109-b092-25666577dda7"})[0] == 503


def test_technical_failure_not_reexecuted():
    from execution.runs import RunStore
    fake = Fake(status=ExecutionStatus.TECHNICAL_ERROR)
    store = RunStore(runner=runner(fake), readiness_check=lambda: True)
    assert store.get(RUN_ID)[0] == 404
    assert store.submit(payload())[0] == 503
    assert store.submit(payload())[0] == 503
    assert store.get(RUN_ID)[0] == 503
    assert len(fake.calls) == 3

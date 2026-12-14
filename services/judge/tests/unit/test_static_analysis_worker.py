"""Worker and runner tests for W23-TV1-03."""

import json
import os
import subprocess
import sys

from unittest.mock import patch

import pytest

from static_analysis.runner import analyze_bounded
from static_analysis.result import normalize_result


RUN_TARGET = "static_analysis.runner.subprocess.run"


@pytest.mark.parametrize(
    "config,expected",
    [
        (
            {
                "side_effect": subprocess.TimeoutExpired(
                    "worker", 10
                )
            },
            "PARSER_TIMEOUT",
        ),
        (
            {"side_effect": OSError("start failed")},
            "WORKER_START_FAILED",
        ),
        (
            {
                "return_value": subprocess.CompletedProcess(
                    [], -9, "", ""
                )
            },
            "PARSER_WORKER_FAILED",
        ),
        (
            {
                "return_value": subprocess.CompletedProcess(
                    [], 0, "invalid-json", ""
                )
            },
            "INVALID_WORKER_RESPONSE",
        ),
        (
            {
                "return_value": subprocess.CompletedProcess(
                    [], 0, "[]", ""
                )
            },
            "INVALID_WORKER_RESPONSE",
        ),
        (
            {
                "return_value": subprocess.CompletedProcess(
                    [], 0, '{"status":"UNKNOWN"}', ""
                )
            },
            "INVALID_WORKER_RESPONSE",
        ),
    ],
    ids=[
        "timeout",
        "start-failure",
        "worker-crash",
        "invalid-json",
        "invalid-structure",
        "invalid-status",
    ],
)
def test_runner_technical_errors(config, expected):
    with patch(RUN_TARGET, **config) as mocked_run:
        result = analyze_bounded("x = 1", "python")

    assert result["schema_version"] == "tv1-03-poc-1"
    assert result["language"] == "python"
    assert result["status"] == "TECHNICAL_ERROR"
    assert result["metrics"] is None
    assert result["error_code"] == expected
    assert result["diagnostics"] == []
    assert result["diagnostics_truncated"] is False

    assert mocked_run.call_args.kwargs["timeout"] == 10


def test_worker_memory_limit():
    code = (
        "import resource\n"
        "from static_analysis.worker import apply_memory_limit\n"
        "apply_memory_limit()\n"
        "print(*resource.getrlimit(resource.RLIMIT_AS))\n"
    )

    completed = subprocess.run(
        [sys.executable, "-c", code],
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
    )

    assert completed.stdout.strip() == "268435456 268435456"


def test_worker_invalid_json():
    completed = subprocess.run(
        [sys.executable, "-m", "static_analysis.worker"],
        input="invalid-json",
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
    )

    result = json.loads(completed.stdout)

    assert result["status"] == "TECHNICAL_ERROR"
    assert result["metrics"] is None
    assert result["error_code"] == "ANALYSIS_FAILED"


def test_memory_limit_setup_failure(capsys):
    from static_analysis.worker import main

    with patch(
        "static_analysis.worker.apply_memory_limit",
        side_effect=OSError("limit setup failed"),
    ):
        main()

    result = json.loads(capsys.readouterr().out)

    assert result["status"] == "TECHNICAL_ERROR"
    assert result["metrics"] is None
    assert result["error_code"] == "MEMORY_LIMIT_SETUP_FAILED"


@pytest.mark.parametrize(
    "payload",
    [
        [],
        {"status": "UNKNOWN"},
        {"status": "OK"},
        {"status": "TECHNICAL_ERROR"},
        {
            "language": "python",
            "status": "OK",
            "metrics": {
                "loc": -1,
                "function_count": 0,
                "max_loop_depth": 0,
            },
            "diagnostics": [],
            "diagnostics_truncated": False,
        },
    ],
    ids=[
        "invalid-type",
        "unknown-status",
        "missing-metrics",
        "invalid-technical-error",
        "negative-metrics",
    ],
)
def test_invalid_worker_result(payload):
    result = normalize_result(payload, "python")

    assert result["status"] == "TECHNICAL_ERROR"
    assert result["metrics"] is None
    assert result["error_code"] == "INVALID_WORKER_RESPONSE"


def test_runner_environment_isolation():
    with patch.dict(
        os.environ,
        {"POC_TEST_SECRET": "synthetic-test-value"},
    ):
        with patch(
            RUN_TARGET,
            side_effect=OSError("synthetic failure"),
        ) as mocked_run:
            analyze_bounded("x = 1", "python")

    env = mocked_run.call_args.kwargs["env"]

    assert "POC_TEST_SECRET" not in env

    assert set(env) == {
        "PYTHONPATH",
        "PYTHONDONTWRITEBYTECODE",
        "PYTHONNOUSERSITE",
    }


def test_runner_safe_module_path():
    from pathlib import Path

    with patch(
        RUN_TARGET,
        side_effect=OSError("synthetic failure"),
    ) as mocked_run:
        analyze_bounded("x = 1", "python")

    args = mocked_run.call_args.args[0]
    kwargs = mocked_run.call_args.kwargs

    assert args == [
        sys.executable,
        "-P",
        "-m",
        "static_analysis.worker",
    ]

    assert kwargs["env"]["PYTHONNOUSERSITE"] == "1"
    assert Path(kwargs["env"]["PYTHONPATH"]).is_absolute()
    assert kwargs["cwd"] == Path(kwargs["env"]["PYTHONPATH"])


def test_real_subprocess_timeout():
    real_run = subprocess.run

    def run_slow_process(args, **kwargs):
        return real_run(
            [
                sys.executable,
                "-c",
                "import time; time.sleep(2)",
            ],
            **kwargs,
        )

    with patch(
        "static_analysis.runner.PARSER_TIMEOUT_SECONDS",
        0.2,
    ):
        with patch(
            RUN_TARGET,
            side_effect=run_slow_process,
        ):
            result = analyze_bounded("x = 1", "python")

    assert result["status"] == "TECHNICAL_ERROR"
    assert result["error_code"] == "PARSER_TIMEOUT"
    assert result["metrics"] is None

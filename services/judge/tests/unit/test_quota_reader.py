import subprocess
from unittest.mock import patch

import pytest

from sandbox.quota_evidence import QuotaEvidenceError
from sandbox.quota_reader import read_quota_evidence


@patch("sandbox.quota_reader.parse_quota_evidence")
@patch("sandbox.quota_reader.subprocess.run")
def test_read_quota(run, parse):
    run.return_value = subprocess.CompletedProcess(
        args=[], returncode=0,
        stdout=b"quota evidence", stderr=b"",
    )

    assert read_quota_evidence() is parse.return_value

    parse.assert_called_once_with(b"quota evidence")

    args, kwargs = run.call_args

    assert args[0] == (
        "/usr/bin/sudo",
        "-n",
        "--",
        "/usr/local/libexec/judge-quota-state-probe",
    )
    assert kwargs["shell"] is False
    assert kwargs["timeout"] == 10
    assert kwargs["close_fds"] is True
    assert kwargs["cwd"] == "/"
    assert kwargs["stdin"] == subprocess.DEVNULL
    assert kwargs["env"] == {
        "PATH": "/usr/bin:/bin",
        "LANG": "C",
        "LC_ALL": "C",
    }


@pytest.mark.parametrize("returncode", [1, 2, 126, 127, -9])
@patch("sandbox.quota_reader.subprocess.run")
def test_nonzero_exit(run, returncode):
    run.return_value = subprocess.CompletedProcess(
        args=[], returncode=returncode,
        stdout=b"partial evidence", stderr=b"",
    )

    with pytest.raises(QuotaEvidenceError):
        read_quota_evidence()


@pytest.mark.parametrize("error", [
    PermissionError(),
    FileNotFoundError(),
    subprocess.TimeoutExpired("sudo", 10),
])
@patch("sandbox.quota_reader.subprocess.run")
def test_process_failure(run, error):
    run.side_effect = error

    with pytest.raises(QuotaEvidenceError):
        read_quota_evidence()


@pytest.mark.parametrize("output", [
    b"",
    b"invalid evidence",
    b"x" * 16385,
])
@patch("sandbox.quota_reader.subprocess.run")
def test_invalid_output(run, output):
    run.return_value = subprocess.CompletedProcess(
        args=[], returncode=0,
        stdout=output, stderr=b"",
    )

    with pytest.raises(QuotaEvidenceError):
        read_quota_evidence()


@patch("sandbox.quota_reader.subprocess.run")
def test_unexpected_stderr(run):
    run.return_value = subprocess.CompletedProcess(
        args=[], returncode=0,
        stdout=b"evidence", stderr=b"warning",
    )

    with pytest.raises(QuotaEvidenceError):
        read_quota_evidence()

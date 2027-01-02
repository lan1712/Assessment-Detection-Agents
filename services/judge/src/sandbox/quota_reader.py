"""Read kernel quota through the fixed privileged helper."""

import subprocess

from sandbox.box_layout import BoxLayout

from sandbox.quota_evidence import (
    QuotaEvidence,
    QuotaEvidenceError,
    parse_quota_evidence,
)


_COMMAND = (
    "/usr/bin/sudo",
    "-n",
    "--",
    "/usr/local/libexec/judge-quota-state-probe",
)


def read_quota_evidence(*, box_id=0) -> QuotaEvidence:
    layout = BoxLayout(box_id)
    command = _COMMAND[:-1] + (layout.quota_helper,)
    try:
        result = subprocess.run(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            shell=False,
            close_fds=True,
            cwd="/",
            env={
                "PATH": "/usr/bin:/bin",
                "LANG": "C",
                "LC_ALL": "C",
            },
            timeout=10,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        raise QuotaEvidenceError(
            "Quota helper unavailable"
        ) from exc

    if result.returncode != 0:
        raise QuotaEvidenceError(
            "Quota helper failed"
        )

    if result.stderr != b"":
        raise QuotaEvidenceError(
            "Unexpected quota diagnostic"
        )

    if box_id == 0:
        return parse_quota_evidence(result.stdout)
    return parse_quota_evidence(result.stdout, box_id=box_id)

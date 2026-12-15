from unittest.mock import MagicMock

import pytest

from execution.models import PreparationStatus
from sandbox.language_adapters import get_language_adapter
from sandbox.resource_profiles import get_resource_profile
from sandbox.runtime_transport import (
    IsolateRuntimeTransport,
    PhaseEvidence,
)


@pytest.mark.parametrize("language", ["cpp", "python"])
@pytest.mark.parametrize("metadata,expected", [
    (
        b"status:RE\nexitcode:1\n",
        PreparationStatus.COMPILE_ERROR,
    ),
    (
        b"status:RE\nexitcode:2\n",
        PreparationStatus.TECHNICAL_ERROR,
    ),
    (
        b"status:SG\nexitsig:11\n",
        PreparationStatus.TECHNICAL_ERROR,
    ),
    (
        b"status:SG\nexitsig:9\n",
        PreparationStatus.TECHNICAL_ERROR,
    ),
    (
        b"status:XX\n",
        PreparationStatus.TECHNICAL_ERROR,
    ),
    (
        b"status:TO\n",
        PreparationStatus.TECHNICAL_ERROR,
    ),
])
def test_compile_failure(language, metadata, expected):
    driver = MagicMock()

    driver.execute.return_value = PhaseEvidence(
        returncode=1,
        metadata=(
            b"time:0.010\n"
            b"time-wall:0.012\n"
            b"cg-mem:2048\n"
            + metadata
        ),
        stdout=b"",
        stdout_overflow=False,
        stderr_overflow=False,
        capture_complete=True,
        cleanup_confirmed=True,
    )

    transport = IsolateRuntimeTransport(driver=driver)

    result = transport.prepare(
        get_language_adapter(language),
        get_resource_profile(
            language,
            f"{language}-v1",
        ),
        "synthetic source",
    )

    assert result.status is expected

    transport.cleanup()

    driver.release.assert_called_once()

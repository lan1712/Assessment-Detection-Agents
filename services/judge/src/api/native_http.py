"""Explicit native HTTP application factory.

No default native backend and no host or mock fallback.
"""

from api.http_app import create_app
from api.native_integration import NativeIntegration


def create_native_app(
    *,
    contract,
    api_key,
    runner,
    readiness_check,
    enable_runs=False,
    run_ledger_directory=None,
    ide_admission=None,
):
    if run_ledger_directory is not None and enable_runs is not True:
        raise ValueError("Run ledger requires explicit run feature")
    if ide_admission is not None and (run_ledger_directory is None or not callable(ide_admission)):
        raise ValueError("IDE admission requires explicit ledger")
    integration = NativeIntegration(
        contract=contract,
        runner=runner,
        readiness_check=readiness_check,
    )

    app = create_app(
        contract=contract,
        api_key=api_key,
        integration=integration,
        readiness_check=integration.is_ready,
    )

    if enable_runs is True:
        from api.runs_http import install_runs

        install_runs(
            app, api_key=api_key, runner=runner,
            readiness_check=readiness_check,
            ledger_directory=run_ledger_directory, admission=ide_admission,
        )
    elif enable_runs is not False:
        raise ValueError("Invalid run feature flag")

    app.title = "Judge Static Native"

    return app

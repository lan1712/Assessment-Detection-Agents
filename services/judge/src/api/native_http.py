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
):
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

    app.title = "Judge Static Native"

    return app

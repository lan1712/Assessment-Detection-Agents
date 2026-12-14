"""Local RC1 validation using an externally supplied contract."""

import json

from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker
from jsonschema.exceptions import ValidationError
from referencing import Registry


SCHEMA_NAMES = (
    "JudgeRequest",
    "JudgeResponse",
    "StaticRequest",
    "StaticResponse",
    "Error",
    "Health",
)


class ContractValidationError(ValueError):
    """Payload does not match the configured contract."""


class RC1Contract:
    """Validate local synthetic payloads against private RC1."""

    def __init__(self, schema_path: str | Path):
        document = json.loads(
            Path(schema_path).read_text(
                encoding="utf-8-sig"
            )
        )

        if document.get("openapi") != "3.1.0":
            raise ValueError("Unsupported OpenAPI version")

        if document.get("info", {}).get("version") != "1.1-rc1":
            raise ValueError("Unsupported contract version")

        components = document["components"]
        schemas = components["schemas"]

        self._validators = {}

        for name in SCHEMA_NAMES:
            Draft202012Validator.check_schema(
                schemas[name]
            )

            self._validators[name] = Draft202012Validator(
                {
                    "components": components,
                    "$ref": "#/components/schemas/" + name,
                },
                format_checker=FormatChecker(),
                registry=Registry(),
            )

    def validate(
        self,
        schema_name: str,
        payload: Any,
    ) -> None:
        if schema_name not in self._validators:
            raise ValueError("Unsupported schema name")

        try:
            self._validators[schema_name].validate(
                payload
            )
        except ValidationError:
            raise ContractValidationError(
                schema_name + " validation failed"
            ) from None

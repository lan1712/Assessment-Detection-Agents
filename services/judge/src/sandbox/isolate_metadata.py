"""Bounded parser for Isolate metadata.

Parsing alone does not establish a submission verdict.
Missing measurements remain None.
"""

import re

from dataclasses import dataclass
from decimal import Decimal, ROUND_CEILING


class MetadataError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class IsolateMetadata:
    runtime_ms: int | None
    wall_time_ms: int | None
    memory_kib: int | None
    exitcode: int | None
    exitsig: int | None
    status: str | None
    oom_killed: bool
    killed: bool


def _integer(fields, key, minimum=0, maximum=2**63-1):
    value = fields.get(key)

    if value is None:
        return None

    if not re.fullmatch(r"[0-9]{1,19}", value):
        raise MetadataError("Invalid integer metadata")

    number = int(value)

    if not minimum <= number <= maximum:
        raise MetadataError("Metadata integer out of range")

    return number


def _milliseconds(fields, key):
    value = fields.get(key)

    if value is None:
        return None

    if not re.fullmatch(
        r"[0-9]{1,9}(?:\.[0-9]{1,9})?",
        value,
    ):
        raise MetadataError("Invalid time metadata")

    return int(
        (Decimal(value) * 1000).to_integral_value(
            rounding=ROUND_CEILING
        )
    )


def parse_metadata(data: bytes) -> IsolateMetadata:
    if type(data) is not bytes:
        raise MetadataError("Invalid metadata type")

    if not data or len(data) > 16384:
        raise MetadataError("Invalid metadata size")

    try:
        text = data.decode("utf-8")
    except UnicodeError:
        raise MetadataError("Invalid metadata encoding") from None

    if "\x00" in text:
        raise MetadataError("Invalid metadata content")

    fields = {}

    for line in text.splitlines():
        key, separator, value = line.partition(":")

        if (
            not separator
            or not re.fullmatch(r"[a-z][a-z0-9-]*", key)
            or key in fields
            or not value
        ):
            raise MetadataError("Invalid metadata field")

        fields[key] = value

    status = fields.get("status")

    if status not in (None, "RE", "SG", "TO", "XX"):
        raise MetadataError("Unknown Isolate status")

    exitcode = _integer(fields, "exitcode", 0, 255)
    exitsig = _integer(fields, "exitsig", 1, 64)

    if exitcode is not None and exitsig is not None:
        raise MetadataError("Conflicting exit metadata")

    return IsolateMetadata(
        runtime_ms=_milliseconds(fields, "time"),
        wall_time_ms=_milliseconds(fields, "time-wall"),
        memory_kib=_integer(fields, "cg-mem"),
        exitcode=exitcode,
        exitsig=exitsig,
        status=status,
        oom_killed=bool(
            _integer(fields, "cg-oom-killed", 0, 1)
        ),
        killed=bool(
            _integer(fields, "killed", 0, 1)
        ),
    )

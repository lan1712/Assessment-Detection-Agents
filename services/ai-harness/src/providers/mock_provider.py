"""Deterministic offline test double; deliberately contains no network client."""
from copy import deepcopy
import json
from pathlib import Path
from typing import Any

from .base import LLMProvider

_STATUSES = frozenset({"OK", "TIMEOUT", "RATE_LIMIT", "INVALID_JSON", "AUTH_ERROR"})


class MockProvider(LLMProvider):
    """One scripted instance per test/run; do not share across concurrent runs."""

    def __init__(self, script: list[dict[str, Any]], *, mode: str = "MOCK") -> None:
        if mode != "MOCK":
            raise ValueError("LIVE_DISABLED")
        if not isinstance(script, list) or not script or any(
            not isinstance(item, dict)
            or not isinstance(item.get("status"), str)
            or item["status"] not in _STATUSES
            for item in script
        ):
            raise ValueError("invalid mock script")
        # Keep independent copies; intentionally do not validate candidate scores here.
        self._script = deepcopy(script)
        self._index = 0

    @classmethod
    def from_file(cls, path: Path, *, mode: str = "MOCK") -> "MockProvider":
        if mode != "MOCK":
            raise ValueError("LIVE_DISABLED")
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, json.JSONDecodeError) as exc:
            raise ValueError("invalid mock fixture") from exc
        if not isinstance(data, dict) or "script" not in data:
            raise ValueError("invalid mock fixture")
        return cls(data["script"], mode=mode)

    def generate(self, prompt: str) -> dict[str, Any]:
        # Prompt intentionally unused: the fixture controls the response, not AI.
        if self._index >= len(self._script):
            raise ValueError("fixture exhausted")
        response = deepcopy(self._script[self._index])
        self._index += 1
        return response

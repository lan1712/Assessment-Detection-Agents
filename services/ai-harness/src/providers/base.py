"""Small local provider boundary for Issue #7, not the final provider contract."""
from typing import Any, Protocol


class LLMProvider(Protocol):
    def generate(self, prompt: str) -> dict[str, Any]:
        """Return a provider response, not a validated assessment."""
        ...

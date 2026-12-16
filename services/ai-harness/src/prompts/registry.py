"""Resolve trusted, versioned Mock instructions from the authorized local toolkit."""
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path


_METHODS = {"v1": {"A", "B"}, "v2": {"C", "OFFICIAL"}, "v3": {"C", "OFFICIAL"}}


@dataclass(frozen=True)
class Prompt:
    version: str
    digest: str
    instructions: str


class PromptRegistry:
    def __init__(self, toolkit: Path):
        self._prompts = {}
        try:
            config = toolkit / "config" / "prompt_registry.json"
            entries = json.loads(config.read_text(encoding="utf-8-sig"))["entries"]
            for row in entries:
                version = row["version"]
                if (version not in _METHODS or version in self._prompts
                        or set(row["methods"]) != _METHODS[version]
                        or row["effective_file"] != f"{version}.effective.md"):
                    raise ValueError("INVALID_PROMPT_REGISTRY")
                raw = (toolkit / "prompts" / row["effective_file"]).read_bytes()
                digest = sha256(raw).hexdigest()
                if digest != row["sha256"] or not raw.strip():
                    raise ValueError("PROMPT_HASH_MISMATCH")
                self._prompts[version] = Prompt(version, digest, raw.decode("utf-8"))
        except (KeyError, TypeError, OSError, UnicodeError, json.JSONDecodeError):
            raise ValueError("INVALID_PROMPT_REGISTRY") from None
        if self._prompts.keys() != _METHODS.keys():
            raise ValueError("INVALID_PROMPT_REGISTRY")

    def select(self, method: str, version: str, expected_hash: str | None = None) -> Prompt:
        if version not in self._prompts or method not in _METHODS[version]:
            raise ValueError("PROMPT_VERSION_MISMATCH")
        prompt = self._prompts[version]
        if expected_hash is not None and prompt.digest != expected_hash:
            raise ValueError("PROMPT_HASH_MISMATCH")
        return prompt

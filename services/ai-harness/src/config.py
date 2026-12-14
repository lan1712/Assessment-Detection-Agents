"""Local synthetic demo configuration, not a deployment configuration."""
from dataclasses import dataclass, field
import os
from pathlib import Path
from uuid import UUID

from .providers.gemini_worker import GeminiDemo


@dataclass(frozen=True)
class Settings:
    local_service_key: str = field(repr=False)
    deployment_epoch: UUID
    mode: str = "MOCK"
    schema_dir: Path | None = None
    mock_script: Path | None = None
    mock_adapter: str = "SCRIPT"
    gemini: GeminiDemo | None = field(default=None, repr=False)

    def __post_init__(self) -> None:
        if self.mode == "GEMINI":
            if not self.gemini or self.mock_script or self.mock_adapter != "SCRIPT":
                raise ValueError("GEMINI_DEMO_CONFIG_REQUIRED")
        elif self.mode != "MOCK" or self.gemini is not None:
            raise ValueError("LIVE_DISABLED")
        if self.mock_adapter not in ("SCRIPT", "GEMINI"):
            raise ValueError("INVALID_MOCK_ADAPTER")
        if (not isinstance(self.local_service_key, str)
            or len(self.local_service_key) < 32
            or not self.local_service_key.isascii()
            or not self.local_service_key.isalnum()):
            raise ValueError("local service key must be at least 32 ASCII alphanumeric characters")
        if not isinstance(self.deployment_epoch, UUID):
            raise ValueError("local epoch must be a UUID")

    @classmethod
    def from_env(cls) -> "Settings":
        key = os.environ.get("AI_HARNESS_LOCAL_KEY")
        epoch = os.environ.get("AI_HARNESS_LOCAL_EPOCH")
        if not key or not epoch:
            raise ValueError("local key and epoch required")
        folder = os.environ.get("TV3_SCHEMA_DIR")
        script = os.environ.get("AI_HARNESS_MOCK_SCRIPT")
        if os.environ.get("AI_HARNESS_MODE") == "GEMINI":
            if script or os.getenv("AI_HARNESS_MOCK_ADAPTER"):
                raise ValueError("REMOVE_MOCK_SETTINGS_FOR_GEMINI")
            return cls(key, UUID(epoch), "GEMINI", Path(folder) if folder else None,
                       gemini=GeminiDemo.from_env())
        if script and os.environ.get("AI_HARNESS_MODE") != "MOCK":
            raise ValueError("Explicit AI_HARNESS_MODE=MOCK required for assessment")
        return cls(key, UUID(epoch), os.environ.get("AI_HARNESS_MODE", "MOCK"),
                   Path(folder) if folder else None, Path(script) if script else None,
                   os.environ.get("AI_HARNESS_MOCK_ADAPTER", "SCRIPT"))

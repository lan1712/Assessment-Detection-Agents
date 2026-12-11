"""Local-only mock configuration, not a deployment configuration."""
from dataclasses import dataclass, field
import os
from uuid import UUID


@dataclass(frozen=True)
class Settings:
    local_service_key: str = field(repr=False)
    deployment_epoch: UUID
    mode: str = "MOCK"

    def __post_init__(self) -> None:
        if self.mode != "MOCK":
            raise ValueError("LIVE_DISABLED")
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
        return cls(key, UUID(epoch), os.environ.get("AI_HARNESS_MODE", "MOCK"))

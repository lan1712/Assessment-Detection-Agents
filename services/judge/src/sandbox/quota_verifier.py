"""Fail-closed verification of trusted quota evidence."""

from collections.abc import Callable

from sandbox.quota_evidence import QuotaEvidence


class QuotaVerifier:
    def __init__(
        self,
        *,
        reader: Callable[[], QuotaEvidence],
    ) -> None:
        if not callable(reader):
            raise TypeError("Quota reader must be callable")

        self._reader = reader

    def _read(self) -> QuotaEvidence | None:
        try:
            result = self._reader()

            if type(result) is not QuotaEvidence:
                return None

            values = (
                result.block_soft_kib,
                result.block_hard_kib,
                result.inode_soft,
                result.inode_hard,
                result.current_bytes,
                result.current_inodes,
            )

            if any(
                type(value) is not int
                or value < 0
                or value > 2**64 - 1
                for value in values
            ):
                return None

            if not (
                0 < result.block_soft_kib
                <= result.block_hard_kib
                and 0 < result.inode_soft
                <= result.inode_hard
            ):
                return None

            return result

        except Exception:
            return None

    def verify_empty(self) -> bool:
        evidence = self._read()

        return (
            evidence is not None
            and evidence.is_empty()
        )

    def verify_limits(
        self,
        *,
        disk_kib: int,
        inode_limit: int,
    ) -> bool:
        evidence = self._read()

        return (
            evidence is not None
            and evidence.matches_limits(
                disk_kib=disk_kib,
                inode_limit=inode_limit,
            )
        )

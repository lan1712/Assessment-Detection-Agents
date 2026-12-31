"""Opt-in private IDE ledger. One process, durable reservations, no replay.

The operator must supply an existing private directory on trusted local storage.
Result bodies expire; compact reservations are retained for the ledger lifetime.
No source, input or expected output is persisted by this module.
"""
import fcntl
import json
import os
import stat
import tempfile
from pathlib import Path
from uuid import UUID
from weakref import finalize


_MODES = ("RUN_CODE", "RUN_TEST")
_BOX_STATES = ("BUSY", "RELEASED", "QUARANTINED", "UNKNOWN")


def unknown_result(run_id, mode, box_status):
    return {"run_id": run_id, "mode": mode, "status": "FAILED",
            "error_code": "RUN_OUTCOME_UNKNOWN", "box_status": box_status}



class IdeRunLedger:
    """Called under RunStore's mutex; an exclusive lock prevents two owners."""

    def __init__(self, directory, *, clock, retention=900):
        path = Path(directory)
        if not path.is_absolute() or path.is_symlink():
            raise ValueError("Private absolute ledger directory required")
        info = path.stat()
        if (not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid()
                or stat.S_IMODE(info.st_mode) != 0o700):
            raise ValueError("Private ledger directory must be owned by Judge (0700)")
        fd = os.open(path / ".owner.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        owner = os.fdopen(fd, "r+b")
        try:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                    or stat.S_IMODE(info.st_mode) != 0o600 or info.st_nlink != 1):
                raise ValueError("Invalid ledger owner lock")
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BaseException:
            owner.close()
            raise
        self._owner = owner
        self._finalizer = finalize(self, owner.close)
        self._path = path
        self._clock = clock
        self._retention = retention
        self._next_sweep = float("-inf")
        self._active = set()
        # A crash may leave an unpublished temporary result. It was never
        # authoritative, and must not retain private output indefinitely.
        with os.scandir(path) as entries:
            for item in entries:
                if item.name.startswith(".pending-"):
                    info = item.stat(follow_symlinks=False)
                    if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                            or stat.S_IMODE(info.st_mode) != 0o600 or info.st_nlink != 1):
                        raise ValueError("Invalid ledger temporary file")
                    os.unlink(item.path)

    def _write(self, run_id, record):
        # Atomic replace and fsync before admitting execution or reporting success.
        fd, name = tempfile.mkstemp(prefix=".pending-", dir=self._path)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                json.dump(record, stream, ensure_ascii=False, separators=(",", ":"))
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(name, self._path / (run_id + ".json"))
            directory = os.open(self._path, os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
        finally:
            try:
                os.unlink(name)
            except FileNotFoundError:
                pass

    def _read(self, run_id):
        try:
            fd = os.open(self._path / (run_id + ".json"), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except FileNotFoundError:
            return None
        with os.fdopen(fd, "r", encoding="utf-8") as stream:
            info = os.fstat(fd)
            if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid()
                    or stat.S_IMODE(info.st_mode) != 0o600 or info.st_nlink != 1
                    or info.st_size > 1024 * 1024):
                raise ValueError("Invalid ledger record")
            record = json.load(stream)
        if (set(record) != {"digest", "status", "body", "expires_at"}
                or record["status"] not in (200, 202)
                or not isinstance(record["body"], dict)):
            raise ValueError("Invalid ledger record")
        body = record["body"]
        if (body.get("run_id") != run_id or body.get("mode") not in _MODES
                or body.get("box_status") not in _BOX_STATES
                or (record["status"] == 202) != (body["box_status"] == "BUSY")
                or (record["status"] == 202) != (body.get("status") == "PROCESSING")
                or (record["status"] == 200 and body.get("status") not in ("DONE", "FAILED"))
                or (body.get("status") == "DONE" and body["box_status"] != "RELEASED")
                or (record["digest"] is None and
                    (record["status"] != 200 or body["box_status"] != "RELEASED"
                     or body.get("status") != "FAILED"))
                or (record["digest"] is not None and len(bytes.fromhex(record["digest"])) != 32)):
            raise ValueError("Invalid ledger record")
        if record["expires_at"] is not None and self._clock() >= record["expires_at"]:
            record = {"digest": record["digest"], "status": 200,
                      "body": unknown_result(run_id, body["mode"], body["box_status"]),
                      "expires_at": None}
            self._write(run_id, record)
        return record

    def lookup(self, run_id):
        record = self._read(run_id)
        if record is None:
            return None
        status, body = record["status"], record["body"]
        if status == 202 and run_id not in self._active:
            # Prior process may have executed it: never infer a release.
            status, body = 200, unknown_result(run_id, body["mode"], "UNKNOWN")
        if body["box_status"] == "RELEASED":
            # A previous rename may have succeeded even if its directory fsync
            # failed. Reconfirm durability before emitting an acknowledgement.
            fd = os.open(self._path / (run_id + ".json"), os.O_RDONLY | os.O_NOFOLLOW)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
            directory = os.open(self._path, os.O_DIRECTORY | os.O_NOFOLLOW)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
        digest = record["digest"]
        return (None if digest is None else bytes.fromhex(digest)), status, body

    def _sweep(self):
        now = self._clock()
        if now < self._next_sweep:
            return
        # Stream directory entries; no unbounded in-memory index.
        with os.scandir(self._path) as entries:
            for item in entries:
                if not item.name.endswith(".json"):
                    continue
                run_id = item.name[:-5]
                if str(UUID(run_id)) != run_id:
                    raise ValueError("Unexpected ledger record name")
                self._read(run_id)
        self._next_sweep = now + 60

    def reserve(self, run_id, digest, body, capacity):
        self._sweep()
        if len(self._active) >= capacity:
            return False
        if self._read(run_id) is not None:
            raise ValueError("Already reserved")
        self._write(run_id, {"digest": digest.hex(), "status": 202,
                             "body": body, "expires_at": None})
        self._active.add(run_id)
        return True

    def complete(self, run_id, digest, status, body):
        try:
            self._write(run_id, {"digest": digest.hex(), "status": status,
                                 "body": body,
                                 "expires_at": self._clock() + self._retention})
        finally:
            self._active.discard(run_id)

    def fence_missing(self, run_id, mode):
        """Seal only an absent ID, before returning any RELEASED acknowledgement."""
        if self._read(run_id) is not None:
            raise ValueError("Already reserved")
        body = unknown_result(run_id, mode, "RELEASED")
        self._write(run_id, {"digest": None, "status": 200, "body": body,
                             "expires_at": None})

    def abandon(self, run_id):
        self._active.discard(run_id)

"""Local mock retry checkpoints. One checkpoint path identifies one logical run."""
import hashlib
import json
import os
import tempfile
from contextlib import contextmanager
from pathlib import Path


class Checkpoint:
    def __init__(self, path, method, inputs, repair_limit):
        self.path = path
        self.repair_limit = repair_limit
        encoded = json.dumps([method, inputs, repair_limit], allow_nan=False, sort_keys=True).encode()
        binding = hashlib.sha256(encoded).hexdigest()
        self.data = {"binding": binding, "repairs": 0, "accepted": {}, "pending": None,
                     "terminal": None}
        if path is not None and path.exists():
            saved = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(saved, dict) or saved.get("binding") != binding:
                raise ValueError("RUN_BINDING_MISMATCH")
            if (saved.keys() != self.data.keys() or type(saved["repairs"]) is not int
                    or not 0 <= saved["repairs"] <= repair_limit or not isinstance(saved["accepted"], dict)):
                raise ValueError("INVALID_CHECKPOINT")
            self.data = saved
        if self.data["terminal"]:
            raise ValueError(self.data["terminal"])

    def save(self):
        if self.path is None:
            return
        stream = tempfile.NamedTemporaryFile(dir=self.path.parent, delete=False)
        temp = Path(stream.name)
        try:
            with stream:
                stream.write(json.dumps(self.data, allow_nan=False).encode())
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temp, self.path)
        finally:
            temp.unlink(missing_ok=True)


@contextmanager
def scoring_checkpoint(path, method, inputs, repair_limit):
    if type(repair_limit) is not int or not 0 <= repair_limit <= 2:
        raise ValueError("INVALID_REPAIR_LIMIT")
    if path is None:
        yield Checkpoint(None, method, inputs, repair_limit)
        return
    path = Path(path)
    # Lock a stable sidecar because the checkpoint itself is atomically replaced.
    # The OS releases the lock if a CLI process terminates.
    with path.with_name(path.name + ".lock").open("a+b") as lock:
        lock.seek(0)
        try:
            if os.name == "nt":
                import msvcrt
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise ValueError("RUN_BUSY") from exc
        checkpoint = Checkpoint(path, method, inputs, repair_limit)
        checkpoint.save()
        yield checkpoint

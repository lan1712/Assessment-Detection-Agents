"""Fail-closed environment checks for the dedicated Judge VM."""

import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess

from sandbox.quota_reader import read_quota_evidence
from sandbox.quota_verifier import QuotaVerifier


BOX_ROOT = Path("/var/local/lib/isolate")
BOX = BOX_ROOT / "0"

RUNTIME = Path("/var/lib/judge-runtime")
STATE = RUNTIME / "state"
METADATA = RUNTIME / "metadata"
CAPTURE = RUNTIME / "capture"

LOCK_ROOT = Path("/run/isolate/locks")

CG_ROOT = Path(
    "/sys/fs/cgroup/isolate.slice/isolate.service"
)
CG_BOX = CG_ROOT / "box-0"

ISOLATE = Path("/usr/local/bin/isolate")
CONFIG = Path("/usr/local/etc/isolate")

ISOLATE_SHA = (
    "593a0b8b19c603e8ffef86337c3a4324"
    "ef61988f7196ac1c645f056faaf139f7"
)

CONFIG_SHA = (
    "a69ed2ab6c1ead5743cd0658f5a463149"
    "e2c2568beaf141f4c698f4543ea8264"
)

QUOTA_UUID = "2eea4efd-c000-4fe6-8f05-108d2dccfad7"

QUOTA_IMAGE = (
    "/var/local/lib/judge-storage/isolate-quota.img"
)


def _matches(path, kind, uid, gid, mode):
    info = path.lstat()

    return (
        stat.S_IFMT(info.st_mode) == kind
        and stat.S_IMODE(info.st_mode) == mode
        and info.st_uid == uid
        and info.st_gid == gid
    )


def _trusted_directory(path):
    info = path.lstat()

    return (
        stat.S_ISDIR(info.st_mode)
        and info.st_uid == 0
        and not (info.st_mode & 0o022)
    )


def _trusted_ancestors(path):
    return all(
        _trusted_directory(parent)
        for parent in reversed(path.parents)
    )


def _absent(path):
    try:
        path.lstat()
    except FileNotFoundError:
        return True

    return False


def _sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(
            stream, "sha256"
        ).hexdigest()


def _command(*args):
    result = subprocess.run(
        args,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        shell=False,
        close_fds=True,
        cwd="/",
        env={
            "PATH": "/usr/bin:/bin",
            "LANG": "C",
            "LC_ALL": "C",
        },
        timeout=5,
        check=True,
    )

    if result.stderr or len(result.stdout) > 16384:
        raise RuntimeError("Invalid environment evidence")

    return result.stdout.decode("ascii")


class EnvironmentVerifier:
    _uid = 996
    _iso_hash = ISOLATE_SHA
    _config_hash = CONFIG_SHA
    _uuid = QUOTA_UUID
    _mount_flags = frozenset({"rw", "nosuid", "nodev"})

    def __init__(self, *, quota=None):
        self._quota = (
            QuotaVerifier(reader=read_quota_evidence)
            if quota is None else quota
        )

    def _check_mount(self):
        data = json.loads(_command(
            "/usr/bin/findmnt",
            "--json",
            "--mountpoint", str(BOX_ROOT),
            "--output",
            "TARGET,SOURCE,FSTYPE,OPTIONS,UUID",
        ))

        filesystems = data["filesystems"]

        if len(filesystems) != 1:
            return False

        mount = filesystems[0]
        options = set(mount["options"].split(","))

        return (
            mount["target"] == str(BOX_ROOT)
            and mount["source"] == "/dev/loop0"
            and mount["fstype"] == "ext4"
            and mount["uuid"] == self._uuid
            and self._mount_flags.issubset(options)
            and "ro" not in options
            and Path(
                "/sys/block/loop0/loop/backing_file"
            ).read_text().strip() == QUOTA_IMAGE
            and Path(
                "/sys/block/loop0/dev"
            ).read_text().strip() == "7:0"
            and BOX_ROOT.stat().st_dev == os.makedev(7, 0)
        )

    def _check_service(self):
        filesystem = _command(
            "/usr/bin/findmnt",
            "--noheadings",
            "--output", "FSTYPE",
            "--mountpoint", "/sys/fs/cgroup",
        ).strip()

        if filesystem != "cgroup2":
            return False

        if not _trusted_ancestors(CG_ROOT):
            return False

        output = _command(
            "/usr/bin/systemctl", "show", "isolate.service",
            "-p", "ActiveState",
            "-p", "SubState",
            "-p", "Delegate",
            "-p", "ControlGroup",
        )

        fields = dict(
            line.split("=", 1)
            for line in output.splitlines()
        )

        return (
            fields.get("ActiveState") == "active"
            and fields.get("SubState") == "running"
            and fields.get("Delegate") == "yes"
            and fields.get("ControlGroup")
            == "/isolate.slice/isolate.service"
            and _matches(
                CG_ROOT, stat.S_IFDIR, 0, 0, 0o755
            )
            and {"cpu", "memory", "pids"}.issubset(
                (CG_ROOT / "cgroup.controllers")
                .read_text().split()
            )
            and "memory" in (
                CG_ROOT / "cgroup.subtree_control"
            ).read_text().split()
        )

    def _check_environment(self):
        if (
            os.getuid() != self._uid
            or os.geteuid() != self._uid
            or os.getgid() != 986
            or os.getegid() != 986
            or set(os.getgroups()) != {986, 987}
        ):
            return False

        paths = (
            (BOX_ROOT, stat.S_IFDIR, 0, 0, 0o755),
            (RUNTIME, stat.S_IFDIR, 0, 986, 0o750),
            (STATE, stat.S_IFDIR, self._uid, 986, 0o700),
            (METADATA, stat.S_IFDIR, self._uid, 986, 0o700),
            (CAPTURE, stat.S_IFDIR, 0, 986, 0o751),
            (
                CAPTURE / "stderr.fifo",
                stat.S_IFIFO, self._uid, 165536, 0o620,
            ),
            (
                RUNTIME / "lifecycle.lock",
                stat.S_IFREG, 0, 986, 0o660,
            ),
            (LOCK_ROOT, stat.S_IFDIR, 0, 0, 0o755),
            (ISOLATE, stat.S_IFREG, 0, 987, 0o4750),
            (CONFIG, stat.S_IFREG, 0, 0, 0o644),
        )

        if not all(_trusted_ancestors(item[0]) for item in paths):
            return False

        if not all(_matches(*item) for item in paths):
            return False

        if (CAPTURE / "stderr.fifo").lstat().st_nlink != 1:
            return False

        if (RUNTIME / "lifecycle.lock").lstat().st_nlink != 1:
            return False

        if not _absent(STATE / "quarantine"):
            return False

        return (
            _sha256(ISOLATE) == self._iso_hash
            and _sha256(CONFIG) == self._config_hash
            and self._check_mount()
            and self._check_service()
        )

    def _check_idle(self):
        if not _absent(BOX) or not _absent(CG_BOX):
            return False

        if any(METADATA.iterdir()):
            return False

        lock = LOCK_ROOT / "0"

        if _absent(lock):
            return True

        return (
            _matches(lock, stat.S_IFREG, 0, 0, 0o644)
            and lock.lstat().st_nlink == 1
            and lock.lstat().st_size == 0
        )

    def _check_initialized(self):
        lock = LOCK_ROOT / "0"

        return (
            _matches(
                BOX / "box",
                stat.S_IFDIR, self._uid, 986, 0o700,
            )
            and stat.S_ISDIR(CG_BOX.lstat().st_mode)
            and _matches(
                lock, stat.S_IFREG, 0, 0, 0o644
            )
            and lock.lstat().st_nlink == 1
            and lock.lstat().st_size == 12
        )

    def verify_environment(self):
        try:
            return self._check_environment() is True
        except Exception:
            return False

    def verify_idle(self):
        try:
            return (
                self.verify_environment() is True
                and self._check_idle() is True
                and self._quota.verify_empty() is True
            )
        except Exception:
            return False

    def verify_initialized(self):
        try:
            return (
                self.verify_environment() is True
                and self._check_initialized() is True
            )
        except Exception:
            return False

    def verify_quota(self, *, disk_kib, inode_limit):
        try:
            return (
                self.verify_environment() is True
                and self._quota.verify_limits(
                    disk_kib=disk_kib,
                    inode_limit=inode_limit,
                ) is True
            )
        except Exception:
            return False

    def verify_clean(self):
        return self.verify_idle()


class VpsEnvironmentVerifier(EnvironmentVerifier):
    """Explicit #108 deployment only. Never infer this profile from the host."""

    _uid = 999
    _iso_hash = "aae753cd39022fb67eaf409eaa19456a9c865e75ceb2442ffdae01d9fc42e52a"
    _config_hash = "f48acc334499c011569bc637cb6ac30f4d692f87ec7ae6369273f1a9e6cf4ca5"
    _uuid = "f612d724-9454-4aab-be73-c48db4f9e3d7"
    _mount_flags = EnvironmentVerifier._mount_flags | {"usrquota"}

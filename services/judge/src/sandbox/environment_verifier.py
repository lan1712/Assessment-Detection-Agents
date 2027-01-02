"""Fail-closed environment checks for the dedicated Judge VM."""

import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess

from sandbox.box_layout import BoxLayout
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

    _supports_box1 = True

    def __init__(self, *, quota=None, box_id=0):
        self._layout = BoxLayout(box_id)
        if box_id == 1 and not self._supports_box1:
            raise ValueError("Profile does not support box 1")
        if quota is None:
            reader = (
                read_quota_evidence if box_id == 0
                else lambda: read_quota_evidence(box_id=1)
            )
            quota = QuotaVerifier(reader=reader, box_id=box_id)
        self._quota = quota

    @property
    def box_id(self):
        return self._layout.box_id

    def _check_subids(self):
        # Box 1 is approved only on the dedicated VM with this allocation.
        for path in (Path("/etc/subuid"), Path("/etc/subgid")):
            info = path.lstat()
            if (
                not _trusted_ancestors(path)
                or not stat.S_ISREG(info.st_mode)
                or info.st_uid != 0
                or info.st_mode & 0o022
            ):
                return False
            entries = [
                line for line in path.read_text().splitlines()
                if line.startswith("isolate:")
            ]
            if entries != ["isolate:165536:65536"]:
                return False
        return True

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

    def _check_environment(self, *, allow_stale_markers=False):
        if (
            os.getuid() != self._uid
            or os.geteuid() != self._uid
            or os.getgid() != 986
            or os.getegid() != 986
            or set(os.getgroups()) != {986, 987}
        ):
            return False

        layout = self._layout
        paths = (
            (BOX_ROOT, stat.S_IFDIR, 0, 0, 0o755),
            (RUNTIME, stat.S_IFDIR, 0, 986, 0o750),
            (layout.runtime, stat.S_IFDIR, 0, 986, 0o750),
            (layout.state, stat.S_IFDIR, self._uid, 986, 0o700),
            (layout.metadata, stat.S_IFDIR, self._uid, 986, 0o700),
            (layout.capture, stat.S_IFDIR, 0, 986, 0o751),
            (
                layout.fifo,
                stat.S_IFIFO, self._uid, layout.sandbox_gid, 0o620,
            ),
            (
                layout.lifecycle_lock,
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

        if (layout.fifo).lstat().st_nlink != 1:
            return False

        if (layout.lifecycle_lock).lstat().st_nlink != 1:
            return False

        if not allow_stale_markers and not _absent(layout.state / "quarantine"):
            return False

        return (
            _sha256(ISOLATE) == self._iso_hash
            and _sha256(CONFIG) == self._config_hash
            and (self.box_id == 0 or self._check_subids())
            and self._check_mount()
            and self._check_service()
        )

    def _check_idle(self):
        if not _absent(self._layout.box) or not _absent(self._layout.cgroup):
            return False

        if any(self._layout.metadata.iterdir()):
            return False

        lock = self._layout.isolate_lock

        if _absent(lock):
            return True

        return (
            _matches(lock, stat.S_IFREG, 0, 0, 0o644)
            and lock.lstat().st_nlink == 1
            and lock.lstat().st_size == 0
        )

    def _check_initialized(self):
        lock = self._layout.isolate_lock

        return (
            _matches(
                self._layout.box_directory,
                stat.S_IFDIR, self._uid, 986, 0o700,
            )
            and stat.S_ISDIR(self._layout.cgroup.lstat().st_mode)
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

    def verify_pool_idle(self):
        """Idle outside a lease; unlike phase readiness, active is forbidden."""
        try:
            return (
                self.verify_idle() is True
                and _absent(self._layout.state / "active")
            )
        except Exception:
            return False

    def verify_recovery_clean(self):
        """Physical checks only, for locked offline recovery; never admission."""
        try:
            return (
                self._check_environment(allow_stale_markers=True) is True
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

    _supports_box1 = False
    _uid = 999
    _iso_hash = "aae753cd39022fb67eaf409eaa19456a9c865e75ceb2442ffdae01d9fc42e52a"
    _config_hash = "f48acc334499c011569bc637cb6ac30f4d692f87ec7ae6369273f1a9e6cf4ca5"
    _uuid = "f612d724-9454-4aab-be73-c48db4f9e3d7"
    _mount_flags = EnvironmentVerifier._mount_flags | {"usrquota"}


def vps_ide_cutover_confirmed():
    """Fail closed until the old service, supervisor and proxy are stopped."""
    try:
        for unit in ("judge-native.service",
                     "judge-qa114-supervisor-7P46zBr3.service",
                     "judge-private-proxy.socket"):
            result = subprocess.run(
                ["/usr/bin/systemctl", "show", unit,
                 "-p", "LoadState", "-p", "ActiveState"],
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE, timeout=5, check=False,
                env={"PATH": "/usr/bin:/bin", "LANG": "C", "LC_ALL": "C"},
                cwd="/", close_fds=True,
            )
            if result.stderr or len(result.stdout) > 1024:
                return False
            fields = dict(line.split("=", 1) for line in
                          result.stdout.decode("ascii").splitlines())
            if fields.get("ActiveState") != "inactive":
                return False
            if fields.get("LoadState") == "loaded" and result.returncode == 0:
                continue
            # The session-scoped transient supervisor may disappear after stop.
            if (unit == "judge-qa114-supervisor-7P46zBr3.service"
                    and fields.get("LoadState") == "not-found"
                    and result.returncode in (0, 1)):
                continue
            return False
        return True
    except Exception:
        return False


class VpsIdeEnvironmentVerifier(VpsEnvironmentVerifier):
    """Explicit two-box IDE profile; legacy VPS verifier remains single-box."""

    _supports_box1 = True

    def _check_environment(self, *, allow_stale_markers=False):
        return (
            os.uname().nodename == "vpsre-4554655633"
            and _command("/usr/bin/systemd-detect-virt").strip() == "kvm"
            and vps_ide_cutover_confirmed() is True
            and self._check_subids() is True
            and super()._check_environment(
                allow_stale_markers=allow_stale_markers
            ) is True
        )

import pytest

from sandbox.isolate_metadata import (
    MetadataError,
    parse_metadata,
)


NORMAL = (
    "time:0.031\n"
    "time-wall:0.036\n"
    "max-rss:10496\n"
    "cg-mem:3968\n"
    "exitcode:0\n"
)


def test_normal_metadata():
    result = parse_metadata(NORMAL.encode())

    assert result.runtime_ms == 31
    assert result.wall_time_ms == 36
    assert result.memory_kib == 3968
    assert result.exitcode == 0
    assert result.exitsig is None
    assert result.status is None
    assert not result.oom_killed


def test_timeout_metadata():
    result = parse_metadata(
        b"time:2.010\n"
        b"time-wall:2.020\n"
        b"cg-mem:4096\n"
        b"status:TO\n"
        b"killed:1\n"
    )

    assert result.status == "TO"
    assert result.runtime_ms == 2010
    assert result.killed


def test_oom_metadata():
    result = parse_metadata(
        b"time:0.100\n"
        b"time-wall:0.120\n"
        b"cg-mem:65536\n"
        b"status:SG\n"
        b"exitsig:9\n"
        b"cg-oom-killed:1\n"
    )

    assert result.oom_killed
    assert result.exitsig == 9
    assert result.memory_kib == 65536


def test_runtime_error_metadata():
    result = parse_metadata(
        NORMAL.replace(
            "exitcode:0",
            "exitcode:7\nstatus:RE",
        ).encode()
    )

    assert result.status == "RE"
    assert result.exitcode == 7


def test_technical_metadata():
    result = parse_metadata(
        b"status:XX\nmessage:Internal error\n"
    )

    assert result.status == "XX"
    assert result.runtime_ms is None
    assert result.memory_kib is None


def test_fractional_milliseconds_round_up():
    result = parse_metadata(
        NORMAL.replace(
            "time:0.031",
            "time:0.0311",
        ).encode()
    )

    assert result.runtime_ms == 32


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"\xff",
        b"x" * 16385,
        b"time:NaN\n",
        b"time:Infinity\n",
        b"time:-1\n",
        b"time:1e100\n",
        b"time:1\ntime:2\n",
        b"status:UNKNOWN\n",
        b"cg-mem:-1\n",
        b"cg-mem:1.5\n",
        b"exitcode:256\n",
        b"exitsig:0\n",
        b"cg-oom-killed:2\n",
        b"killed:2\n",
        b"invalid line\n",
        b"status:XX\x00\n",
        b"exitcode:0\nexitsig:9\n",
    ],
)
def test_invalid_metadata(data):
    with pytest.raises(MetadataError):
        parse_metadata(data)


def test_missing_metrics_are_not_fabricated():
    result = parse_metadata(b"exitcode:0\n")

    assert result.runtime_ms is None
    assert result.wall_time_ms is None
    assert result.memory_kib is None


def test_max_rss_is_not_substituted_for_cgroup_memory():
    result = parse_metadata(b"max-rss:1024\n")

    assert result.memory_kib is None

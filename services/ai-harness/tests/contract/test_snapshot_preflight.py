import hashlib
import json
import os
from pathlib import Path

import pytest

from src.assessment.score_mock import score_run


class ReachedProvider(Exception):
    pass


class Probe:
    def generate(self, prompt):
        raise ReachedProvider


def test_authorized_snapshot_cases():
    folder = os.environ.get("TV3_SCHEMA_DIR")
    vectors = os.environ.get("TV3_SNAPSHOT_VECTORS")
    if not folder or not vectors:
        pytest.skip("Set TV3_SCHEMA_DIR and TV3_SNAPSHOT_VECTORS to authorized local paths")
    cases = json.loads(Path(vectors).read_text(encoding="utf-8"))["semantic"]
    snapshots = [case for case in cases if case["kind"] == "snapshot"]
    assert {case["expected_valid"] for case in snapshots} == {True, False}
    for case in snapshots:
        snapshot = case["payload"]
        method = "OFFICIAL" if snapshot["mode"] == "OFFICIAL" else snapshot["experiment_method"]
        # Bind a real prompt in memory so that semantic negatives still test evidence.
        version = "v1" if method in ("A", "B") else "v3"
        raw = (Path(folder).parent / "prompts" / f"{version}.effective.md").read_bytes()
        snapshot = dict(snapshot, prompt_version=version, prompt_sha256=hashlib.sha256(raw).hexdigest())
        try:
            score_run(method, snapshot, Probe(), Path(folder))
        except ReachedProvider:
            accepted = True
        except ValueError:
            accepted = False
        else:
            pytest.fail("Scoring returned without a provider")
        assert accepted == case["expected_valid"], case["id"]

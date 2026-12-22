"""Replay the approved 20-sample offline batch. Emit aggregate metrics only."""
import argparse
import hashlib
import json
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path

from research.src.metrics.offline_metrics import (
    EXPECTED_REPLICATES, fmt_dec2, metric_mae, stability_status,
)

ROOT = Path(__file__).resolve().parents[3]


def index_rows(rows):
    result = {}
    for row in rows:
        key = row["sample_id"]
        if not isinstance(key, str) or not key.strip() or key in result:
            raise ValueError("Invalid or repeated sample")
        result[key] = row
    if len(result) != 20:
        raise ValueError("Expected 20 samples")
    return result


def summarize(scores, targets):
    pairs, other, spreads = [], [], []
    stability = Counter()
    for key, (target, correct) in targets.items():
        runs = scores[key]
        if set(runs) != set(EXPECTED_REPLICATES):
            raise ValueError("Missing or unexpected replicate")
        totals = {n: value for n, (value, _) in runs.items()}
        stability[stability_status(totals)] += 1
        spreads.append(max(totals.values()) - min(totals.values()))
        for value, fixed in runs.values():
            pairs.append((value, target))
            other.append((value - fixed, target - correct))
    return dict(samples=len(targets), runs=len(pairs),
                mae_vs_ai_reference=metric_mae(pairs),
                mae_without_correctness=metric_mae(other),
                max_spread=fmt_dec2(Decimal(max(spreads))), stability=stability)


def replay(batch):
    # The harness uses top-level src imports. Load it only for actual replays.
    sys.path.insert(0, str(ROOT / "services/ai-harness"))
    from src.assessment.score_mock import score_run
    from src.providers.mock_provider import MockProvider

    scores = {method: {} for method in "ABC"}
    for key, item in batch.items():
        for method in scores:
            runs = scores[method][key] = {}
            for n in EXPECTED_REPLICATES:
                provider = MockProvider(item["scripts"][method])
                output, _ = score_run(method, item["input"], provider,
                                      ROOT / "contracts/ai-harness/schemas")
                points = {c["criterion_key"]: Decimal(c["score"])
                          for c in output["criterion_scores"]}
                runs[n] = (Decimal(output["total_score"]), points["correctness"])
    return scores


def reference_targets(batch, reference):
    if (reference["kind"] != "AI_REFERENCE_ONLY"
            or reference["independent_ground_truth"] is not False):
        raise ValueError("Expected AI reference only")
    refs = index_rows(reference["samples"])
    if refs.keys() != batch.keys() or Counter(
            r["split"] for r in refs.values()) != {"DEV": 6, "FINAL": 14}:
        raise ValueError("Unexpected sample IDs or split")
    targets = {"ALL": {}, "DEV": {}, "FINAL": {}}
    for key, row in refs.items():
        item = batch[key]
        data = item["input"]
        judge = data["sandbox"]
        if (row["rubric_sha256"] != item["rubric_sha256"]
                or row["test_set_hash"] != judge["test_set_hash"]
                or row["source_sha256"] != judge["source_sha256"]
                or row["source_sha256"] != hashlib.sha256(data["source"].encode()).hexdigest()):
            raise ValueError("Binding mismatch")
        points = {k: Decimal(str(v["points"])) for k, v in row["criteria"].items()}
        limits = {c["key"]: Decimal(c["max_score"]) for c in data["rubric"]["criteria"]}
        total = Decimal(str(row["reference_total"]))
        if (points.keys() != limits.keys()
                or any(not 0 <= v <= limits[k] for k, v in points.items())
                or sum(points.values()) != total
                or points["correctness"] != Decimal(judge["correctness_score"])):
            raise ValueError("Invalid reference scores")
        targets["ALL"][key] = targets[row["split"]][key] = (total, points["correctness"])
    return targets


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inputs", required=True, type=Path)
    parser.add_argument("--reference", required=True, type=Path)
    args = parser.parse_args()
    try:
        with args.inputs.open(encoding="utf-8-sig") as stream:
            batch = index_rows(json.loads(line) for line in stream)
        scores = replay(batch)
        targets = reference_targets(batch, json.loads(args.reference.read_bytes()))
        metrics = {split: {m: summarize(runs, group) for m, runs in scores.items()}
                   for split, group in targets.items()}
    except (ValueError, OSError, KeyError, TypeError, ArithmeticError, AttributeError):
        parser.exit(1, "Mock replay failed. Check private inputs, schemas and reference.\n")
    print(json.dumps(dict(mode="MOCK", independent_ground_truth=False, metrics=metrics), indent=2))


if __name__ == "__main__":
    main()

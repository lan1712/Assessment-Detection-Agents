from __future__ import annotations

import json
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Iterable

from research.src.metrics.offline_metrics import (
    metric_mae,
    stability_status,
    summarize_run_statuses,
)

VALID_METHODS = ("A", "B", "C")


def map_validated_fixture_records(records: Iterable[dict]) -> list[dict]:
    mapped: list[dict] = []
    for r in records:
        method = r.get("method")
        if method not in VALID_METHODS:
            continue
        output = r.get("output") or {}
        criterion_scores = {
            item["criterion_key"]: item["score"]
            for item in (output.get("criterion_scores") or [])
            if "criterion_key" in item and "score" in item
        }
        viva_questions = output.get("viva_questions") or []
        mapped.append(
            {
                "sample_id": str(r.get("sample_id", "")),
                "replicate_no": int(r.get("replicate_no", 1)),
                "method": method,
                "source_mode": str(r.get("source_mode", "MOCK")),
                "repair_rounds": int(r.get("repair_rounds", 0)),
                "status": "VALID",
                "scores": criterion_scores,
                "score": output.get("total_score"),
                "viva_count": len(viva_questions),
            }
        )
    return mapped


def load_validated_abc_records(fixture_path: str | Path) -> list[dict]:
    path = Path(fixture_path)
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise ValueError("Expected JSON list in validated fixture")
    return map_validated_fixture_records(data)


def evaluate_method_mock(
    method: str,
    planned_count: int,
    runs: Iterable[dict],
    gt_by_sample: dict[str, str | int | float | Decimal] | None = None,
) -> dict:
    if method not in VALID_METHODS:
        raise ValueError(f"Unsupported method: {method}")

    run_list = list(runs)
    status_summary = summarize_run_statuses(planned_count=planned_count, runs=run_list)

    gt_map = {k: Decimal(str(v)) for k, v in (gt_by_sample or {}).items()}
    mae_pairs: list[tuple[Decimal, Decimal]] = []
    scores_by_sample: dict[str, list[tuple[int, Decimal | None]]] = defaultdict(list)

    for r in run_list:
        sample_id = str(r.get("sample_id", ""))
        rep_no = int(r.get("replicate_no", 0))
        status = r.get("status")
        raw_score = r.get("score")

        if status == "VALID" and raw_score is not None:
            score_dec = Decimal(str(raw_score))
            scores_by_sample[sample_id].append((rep_no, score_dec))
            if sample_id in gt_map:
                mae_pairs.append((score_dec, gt_map[sample_id]))
        else:
            scores_by_sample[sample_id].append((rep_no, None))

    stability_counts = {"PASS": 0, "FAIL": 0, "INCOMPLETE": 0}
    for _sid, items in scores_by_sample.items():
        ordered = [val for _rep, val in sorted(items, key=lambda item: item[0])]
        st = stability_status(ordered)
        stability_counts[st] = stability_counts.get(st, 0) + 1

    mae_value = metric_mae(mae_pairs) if mae_pairs else "PENDING"

    return {
        "method": method,
        "source_mode": "MOCK",
        "statuses": status_summary,
        "mae": mae_value if mae_value is not None else "PENDING",
        "stability": stability_counts,
        "mae_pairs_count": len(mae_pairs),
    }


def render_abc_mock_markdown(method_reports: dict[str, dict], title_suffix: str = "W23-TV4 / #26") -> str:
    lines = [
        f"# Báo cáo tổng hợp thực nghiệm Mock A/B/C ({title_suffix})",
        "",
        "> **Source mode: MOCK** — Dữ liệu smoke/fixture offline, không gọi API LLM thật, không tự bịa điểm/GT và không quy đổi `INVALID` / `missing` thành `0`.",
        "",
        "| Chỉ số | Phương án A | Phương án B | Phương án C | Ghi chú |",
        "| :--- | :---: | :---: | :---: | :--- |",
    ]

    def cell(m: str, fn) -> str:
        rep = method_reports.get(m)
        if not rep:
            return "PENDING"
        return str(fn(rep))

    rows = [
        ("Source mode", lambda r: r["source_mode"], "Bắt buộc MOCK"),
        ("Planned runs", lambda r: r["statuses"]["planned"], "Số lượt dự kiến"),
        ("Valid runs", lambda r: r["statuses"]["valid"], "status == VALID"),
        ("Invalid runs", lambda r: r["statuses"]["invalid"], "Không quy về 0"),
        ("Technical errors", lambda r: r["statuses"]["technical_error"], "Lỗi kỹ thuật / timeout"),
        ("Missing runs", lambda r: r["statuses"]["missing"], "planned - len(runs)"),
        ("MAE (pairs)", lambda r: f"{r['mae']} ({r['mae_pairs_count']})", "Cần GT consensus độc lập"),
        ("Stability PASS", lambda r: r["stability"]["PASS"], "5 replicate, max-min <= 0.50"),
        ("Stability FAIL", lambda r: r["stability"]["FAIL"], "5 replicate, max-min > 0.50"),
        ("Stability INCOMPLETE", lambda r: r["stability"]["INCOMPLETE"], "Thiếu replicate hoặc None"),
    ]

    for label, extractor, note in rows:
        lines.append(
            f"| **{label}** | {cell('A', extractor)} | {cell('B', extractor)} | {cell('C', extractor)} | {note} |"
        )

    lines.append("")
    return "\n".join(lines)


def round_pct_dec2(num: int, den: int) -> str:
    if den <= 0:
        return "N/A (0/0)"
    pct = (Decimal(num) * Decimal("100")) / Decimal(den)
    return f"{pct.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)}% ({num}/{den})"

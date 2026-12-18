from __future__ import annotations

import json
from collections import defaultdict
from decimal import Decimal
from pathlib import Path
from typing import Iterable

from research.src.metrics.offline_metrics import (
    EXPECTED_REPLICATES,
    metric_mae,
    stability_status,
    summarize_run_statuses,
)

VALID_METHODS = ("A", "B", "C")
EXPECTED_SOURCE_MODE = "MOCK"


def map_validated_fixture_records(records: Iterable[dict]) -> list[dict]:
    mapped: list[dict] = []
    for r in records:
        method = r.get("method")
        if method not in VALID_METHODS:
            continue
        raw_status = r.get("status")
        status = str(raw_status) if (raw_status is not None and raw_status != "VALID") else "VALID"

        output = r.get("output") or {}
        if status != "VALID":
            criterion_scores = None
            total_score = None
            viva_count = 0
        else:
            criterion_scores = {
                item["criterion_key"]: item["score"]
                for item in (output.get("criterion_scores") or [])
                if "criterion_key" in item and "score" in item
            }
            total_score = output.get("total_score")
            viva_count = len(output.get("viva_questions") or [])

        rep_no = int(r.get("replicate_no", 1))
        mapped.append(
            {
                "sample_id": str(r.get("sample_id", "")),
                "replicate_no": rep_no,
                "method": method,
                "source_mode": str(r.get("source_mode", "MOCK")),
                "repair_rounds": int(r.get("repair_rounds", 0)),
                "status": status,
                "scores": criterion_scores,
                "score": total_score,
                "viva_count": viva_count,
                "error_code": r.get("error_code"),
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
    for idx, r in enumerate(run_list):
        run_method = r.get("method")
        if run_method is not None and run_method != method:
            raise ValueError(f"Run at index {idx} has method={run_method!r}, expected {method!r}")
        run_mode = r.get("source_mode", EXPECTED_SOURCE_MODE)
        if run_mode != EXPECTED_SOURCE_MODE:
            raise ValueError(f"Run at index {idx} has source_mode={run_mode!r}, expected {EXPECTED_SOURCE_MODE!r}")

    status_summary = summarize_run_statuses(planned_count=planned_count, runs=run_list)
    over_planned = max(0, len(run_list) - planned_count)

    grouped_by_key: dict[tuple[str, int], list[dict]] = defaultdict(list)
    for r in run_list:
        key = (str(r.get("sample_id", "")), int(r.get("replicate_no", 0)))
        grouped_by_key[key].append(r)

    gt_map = {k: Decimal(str(v)) for k, v in (gt_by_sample or {}).items()}
    mae_pairs: list[tuple[Decimal, Decimal]] = []
    rep_map_by_sample: dict[str, dict[int, Decimal | None]] = defaultdict(dict)
    duplicate_samples: set[str] = set()
    duplicate_replicates = 0

    for (sample_id, rep_no), bucket in sorted(grouped_by_key.items()):
        if len(bucket) > 1:
            duplicate_replicates += len(bucket) - 1
            duplicate_samples.add(sample_id)
            rep_map_by_sample[sample_id][rep_no] = None
            continue

        r = bucket[0]
        status = r.get("status")
        raw_score = r.get("score")
        if status == "VALID" and raw_score is not None:
            score_dec = Decimal(str(raw_score))
            rep_map_by_sample[sample_id][rep_no] = score_dec
            if sample_id in gt_map:
                mae_pairs.append((score_dec, gt_map[sample_id]))
        else:
            rep_map_by_sample[sample_id][rep_no] = None

    stability_counts = {"PASS": 0, "FAIL": 0, "INCOMPLETE": 0}
    for sid, rep_scores in sorted(rep_map_by_sample.items()):
        if sid in duplicate_samples:
            stability_counts["INCOMPLETE"] += 1
            continue
        has_exact_five = set(rep_scores.keys()) == set(EXPECTED_REPLICATES) and len(rep_scores) == 5
        if not has_exact_five:
            stability_counts["INCOMPLETE"] += 1
            continue
        st = stability_status(rep_scores)
        stability_counts[st] = stability_counts.get(st, 0) + 1

    mae_value = metric_mae(mae_pairs) if mae_pairs else "PENDING"

    return {
        "method": method,
        "source_mode": EXPECTED_SOURCE_MODE,
        "statuses": {**status_summary, "over_planned": over_planned},
        "mae": mae_value if mae_value is not None else "PENDING",
        "stability": stability_counts,
        "mae_pairs_count": len(mae_pairs),
        "duplicate_replicates": duplicate_replicates,
    }
def save_abc_mock_chart(method_scores: dict[str, float | None], output_path: str | Path) -> str:
    out_file = Path(output_path)
    methods = ["A", "B", "C"]
    labels: list[str] = []
    numeric_vals: list[float] = []
    for m in methods:
        raw = method_scores.get(m)
        if raw is None:
            labels.append("PENDING / N/A")
            numeric_vals.append(0.0)
        else:
            val = float(raw)
            labels.append(f"{val:.2f}")
            numeric_vals.append(val)

=======
def save_abc_mock_chart(method_scores: dict[str, float], output_path: str | Path) -> str:
    out_file = Path(output_path)
>>>>>>> origin/main
    try:
        import matplotlib.pyplot as plt
    except ImportError:
        out_svg = out_file.with_suffix(".svg")
        out_svg.parent.mkdir(parents=True, exist_ok=True)
<<<<<<< HEAD
        max_v = max(10.0, *(v + 1.0 for v in numeric_vals))
        colors = ["#93C5FD", "#A7F3D0", "#FDE68A"]
        bars_svg = []
        for idx, (m, v, lbl, col) in enumerate(zip(methods, numeric_vals, labels, colors)):
            x = 90 + idx * 150
            is_missing = method_scores.get(m) is None
            h = 0.0 if is_missing else (v / max_v) * 200.0
            y = 250.0 - h
            fill_col = "#E2E8F0" if is_missing else col
            dash_attr = ' stroke-dasharray="4,3"' if is_missing else ""
            bars_svg.append(
                f'<rect x="{x}" y="{y:.1f}" width="70" height="{h:.1f}" fill="{fill_col}" stroke="#334155" stroke-width="1.5"{dash_attr}/>'
            )
            text_y = 242.0 if is_missing else (y - 8.0)
            bars_svg.append(
                f'<text x="{x + 35}" y="{text_y:.1f}" text-anchor="middle" font-size="12" font-family="sans-serif" font-weight="bold">{lbl}</text>'
            )
            bars_svg.append(
                f'<text x="{x + 35}" y="272" text-anchor="middle" font-size="13" font-family="sans-serif">{m}</text>'
            )
=======
        methods = ["A", "B", "C"]
        vals = [float(method_scores.get(m, 0.0)) for m in methods]
        max_v = max(10.0, *(v + 1.0 for v in vals))
        colors = ["#93C5FD", "#A7F3D0", "#FDE68A"]
        bars_svg = []
        for idx, (m, v, col) in enumerate(zip(methods, vals, colors)):
            x = 90 + idx * 150
            h = (v / max_v) * 200.0
            y = 250.0 - h
            bars_svg.append(f'<rect x="{x}" y="{y:.1f}" width="70" height="{h:.1f}" fill="{col}" stroke="#334155" stroke-width="1.5"/>')
            bars_svg.append(f'<text x="{x + 35}" y="{y - 8:.1f}" text-anchor="middle" font-size="13" font-family="sans-serif" font-weight="bold">{v:.2f}</text>')
            bars_svg.append(f'<text x="{x + 35}" y="272" text-anchor="middle" font-size="13" font-family="sans-serif">{m}</text>')
>>>>>>> origin/main
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="310" viewBox="0 0 560 310">'
            '<rect width="100%" height="100%" fill="#FFFFFF"/>'
            '<text x="280" y="28" text-anchor="middle" font-size="14" font-family="sans-serif" font-weight="bold">Smoke Mock A/B/C Scores (tv3_sum_01) [SOURCE_MODE: MOCK]</text>'
            '<line x1="65" y1="250" x2="515" y2="250" stroke="#334155" stroke-width="1.5"/>'
            '<line x1="65" y1="50" x2="65" y2="250" stroke="#334155" stroke-width="1.5"/>'
            + "".join(bars_svg)
            + "</svg>"
        )
        out_svg.write_text(svg, encoding="utf-8")
        return str(out_svg)

<<<<<<< HEAD
    out_file.parent.mkdir(parents=True, exist_ok=True)
    colors = ["#93C5FD", "#A7F3D0", "#FDE68A"]
    fig, ax = plt.subplots(figsize=(6.5, 3.8), dpi=150)
    bars = ax.bar(methods, numeric_vals, color=colors, edgecolor="#334155", linewidth=0.8)
    ax.set_ylim(0, max(10.0, *(v + 1.0 for v in numeric_vals)))
=======
    out_file = Path(output_path)
    out_file.parent.mkdir(parents=True, exist_ok=True)

    methods = ["A", "B", "C"]
    values = [float(method_scores.get(m, 0.0)) for m in methods]
    colors = ["#93C5FD", "#A7F3D0", "#FDE68A"]

    fig, ax = plt.subplots(figsize=(6.5, 3.8), dpi=150)
    bars = ax.bar(methods, values, color=colors, edgecolor="#334155", linewidth=0.8)
    ax.set_ylim(0, max(10.0, *(v + 1.0 for v in values)))
>>>>>>> origin/main
    ax.set_title("Smoke Mock A/B/C Scores (tv3_sum_01) [SOURCE_MODE: MOCK]", fontsize=10, fontweight="bold")
    ax.set_xlabel("Method")
    ax.set_ylabel("Total Score (MOCK)")
    ax.grid(axis="y", linestyle="--", alpha=0.4)

<<<<<<< HEAD
    for m, bar, val, lbl in zip(methods, bars, numeric_vals, labels):
        y_pos = val + 0.15 if method_scores.get(m) is not None else 0.25
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            y_pos,
            lbl,
=======
    for bar, val in zip(bars, values):
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            val + 0.15,
            f"{val:.2f}",
>>>>>>> origin/main
            ha="center",
            va="bottom",
            fontsize=9,
            fontweight="bold",
        )

    fig.tight_layout()
    fig.savefig(out_file)
    plt.close(fig)
    return str(out_file)


def render_abc_mock_markdown(
    method_reports: dict[str, dict],
    title_suffix: str = "W23-TV4 / #26",
    chart_rel_path: str | None = None,
) -> str:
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
<<<<<<< HEAD
            return "PENDING / N/A"
=======
            return "PENDING"
>>>>>>> origin/main
        return str(fn(rep))

    rows = [
        ("Source mode", lambda r: r["source_mode"], "Bắt buộc MOCK"),
        ("Planned runs", lambda r: r["statuses"]["planned"], "Số lượt dự kiến"),
        ("Valid runs", lambda r: r["statuses"]["valid"], "status == VALID & score != None"),
        ("Invalid runs", lambda r: r["statuses"]["invalid"], "Không quy về 0"),
        ("Technical errors", lambda r: r["statuses"]["technical_error"], "Lỗi kỹ thuật / timeout"),
        ("Missing runs", lambda r: r["statuses"]["missing"], "planned - len(runs)"),
        ("MAE (pairs)", lambda r: f"{r['mae']} ({r['mae_pairs_count']})", "Cần GT consensus độc lập"),
        ("Stability PASS", lambda r: r["stability"]["PASS"], "5 replicate phân biệt 1..5, spread <= 0.50"),
        ("Stability FAIL", lambda r: r["stability"]["FAIL"], "5 replicate phân biệt 1..5, spread > 0.50"),
        ("Stability INCOMPLETE", lambda r: r["stability"]["INCOMPLETE"], "Thiếu/trùng replicate hoặc None"),
    ]

    for label, extractor, note in rows:
        lines.append(
            f"| **{label}** | {cell('A', extractor)} | {cell('B', extractor)} | {cell('C', extractor)} | {note} |"
        )

    if chart_rel_path:
        lines.extend(["", f"![Biểu đồ Mock A/B/C]({chart_rel_path})"])

    lines.append("")
    return "\n".join(lines)


def round_pct_dec2(num: int, den: int) -> str:
    if den <= 0:
        return "N/A (0/0)"
    pct = (Decimal(num) * Decimal("100")) / Decimal(den)
    return f"{pct.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)}% ({num}/{den})"

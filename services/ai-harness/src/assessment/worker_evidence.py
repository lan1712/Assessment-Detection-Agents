import hashlib
import json
from decimal import Decimal, ROUND_HALF_UP

from jsonschema import Draft202012Validator, FormatChecker


def source_lines(source: str) -> list[str]:
    """Use the same one-based LF/CRLF line boundaries for validation and Viva excerpts."""
    if not source:
        return []
    return source.replace("\r\n", "\n").removesuffix("\n").split("\n")


def snapshot_schema(schema_dir):
    path = schema_dir / "t6_evidence_snapshot.schema.json"
    return json.loads(path.read_text(encoding="utf-8"))


def scoring_inputs(method, inputs, schema_dir, *, evidence_reader=None):
    """Project an RC2 T6 snapshot or use the small, synthetic CLI input."""
    if not isinstance(inputs, dict) or "schema_version" not in inputs:
        return inputs
    schema = snapshot_schema(schema_dir)
    if not Draft202012Validator(schema, format_checker=FormatChecker()).is_valid(inputs):
        raise ValueError("INVALID_SNAPSHOT")
    actual = "OFFICIAL" if inputs["mode"] == "OFFICIAL" else inputs["experiment_method"]
    if actual != method:
        raise ValueError("SNAPSHOT_METHOD_MISMATCH")
    source = inputs["source_code"]
    digest = hashlib.sha256(source.encode("utf-8")).hexdigest()
    if digest != inputs["source_sha256"]:
        raise ValueError("SNAPSHOT_SOURCE_MISMATCH")
    # In the validated RC2 profile all object keys are fixed ASCII names.
    # Numeric leaves are safe integers; decimal model settings are strings.
    profile = inputs["model_profile"].copy()
    params = profile["parameters"].copy()
    for key in ("seed", "max_output_tokens"):
        if params[key] is not None:
            params[key] = int(params[key])
    profile["parameters"] = params
    canonical = json.dumps(profile, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    if hashlib.sha256(canonical.encode("utf-8")).hexdigest() != inputs["profile_sha256"]:
        raise ValueError("SNAPSHOT_PROFILE_MISMATCH")
    criteria = inputs["rubric"]["criteria"]
    if [row["ordinal"] for row in criteria] != list(range(1, len(criteria) + 1)):
        raise ValueError("INVALID_RUBRIC")
    projected = {
        "source": source, "problem": inputs["problem_statement"],
        "rubric": {"criteria": [
            {"key": row["criterion_key"], "max_score": row["max_score"],
             "label": row["label"], "description": row["description"]} for row in criteria
        ]},
    }
    read = evidence_reader or inputs.__getitem__
    if method != "A":
        projected["sandbox"] = read("sandbox_evidence")
        static = read("static_evidence")
        if not static or static["source_sha256"] != digest:
            raise ValueError("INVALID_STATIC")
        projected["static"] = {key: static[key] for key in
                               ("parse_status", "metrics", "style_issues", "diagnostics")}
    if method in ("C", "OFFICIAL"):
        similarity = read("similarity_evidence")
        if not similarity:
            raise ValueError("INSUFFICIENT_EVIDENCE")
        projected["similarity"] = {key: similarity[key] for key in
                                   ("risk_level", "matched_lines", "max_similarity", "ai_explanation")}
    return projected


def fixed_correctness(sandbox, maximum, source, schema_dir):
    schema = snapshot_schema(schema_dir)["properties"]["sandbox_evidence"]
    if not isinstance(sandbox, dict) or not Draft202012Validator(
        schema, format_checker=FormatChecker()
    ).is_valid(sandbox):
        raise ValueError("INVALID_SANDBOX")
    rows = sandbox["test_results"]
    total = sandbox["total_count"]
    passed = sandbox["passed_count"]
    verdict = sandbox["verdict"]
    if (type(total) is not int or type(passed) is not int
            or sandbox["source_sha256"] != hashlib.sha256(source.encode("utf-8")).hexdigest()
            or len(rows) != total
            or [row["ordinal"] for row in rows] != list(range(1, len(rows) + 1))
            or len({row["test_case_id"] for row in rows}) != total
            or sum(row["verdict"] == "AC" for row in rows) != passed):
        raise ValueError("INVALID_SANDBOX")
    if verdict == "CE":
        if any(row["verdict"] != "NOT_RUN" or row["runtime_ms"] is not None
               or row["memory_kib"] is not None for row in rows):
            raise ValueError("INVALID_SANDBOX")
    else:
        first_failure = next((row["verdict"] for row in rows if row["verdict"] != "AC"), "AC")
        if verdict != first_failure or any(row["verdict"] == "NOT_RUN" for row in rows):
            raise ValueError("INVALID_SANDBOX")

    expected = (maximum * passed / total).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if Decimal(sandbox["correctness_score"]) != expected:
        raise ValueError("WORKER_SCORE_MISMATCH")
    return {"criterion_key": "correctness", "score": sandbox["correctness_score"],
            "max_score": str(maximum), "scoring_source": "DETERMINISTIC",
            "reasoning": "Verified against synthetic Judge weights.", "evidence_refs": ["sandbox"]}

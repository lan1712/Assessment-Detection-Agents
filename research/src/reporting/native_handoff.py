"""Read the #57 handoff as data. No submission execution or network access."""
import argparse
import hashlib
import json
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID

DATA = Path(__file__).resolve().parents[2] / "datasets"
PLAN = DATA / "review/smoke_cases.json"
MANIFEST = DATA / "manifests/synthetic_w23_manifest.json"
PACK_HASH = "5a4b06de50cc236b7dec573e28f8790356562730981c4d328b2b96f5ae44fd7e"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(text):
    def unique(items):
        data = dict(items)
        require(len(items) == len(data), "Duplicate JSON key")
        return data

    def invalid(_):
        raise ValueError("Invalid numeric constant")

    return json.loads(text, object_pairs_hook=unique, parse_constant=invalid)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def inventory():
    plan = read_json(PLAN.read_bytes())
    manifest = read_json(MANIFEST.read_bytes())
    groups = {}
    for group in plan["groups"]:
        for sid in group["samples"]:
            require(sid not in groups, "Duplicate plan entry")
            groups[sid] = group
    expected = {f"syn_{lang}_{i:02d}" for lang in ("cpp", "py") for i in range(1, 11)}
    require(len(manifest) == 20 and set(groups) == expected ==
            {m["sample_id"] for m in manifest}, "Unexpected inventory")
    specs = {}
    for sample in manifest:
        sid, lang = sample["sample_id"], sample["language"]
        ext = {"cpp": ".cpp", "python": ".py"}[lang]
        raw = (DATA / "synthetic" / lang / (sid + ext)).read_bytes()
        require(sha(raw) == sample["source_sha256"], f"{sid}: source hash")
        specs[sid] = dict(language=lang, source=raw.decode("utf-8"), source_sha256=sha(raw),
                          expected=groups[sid]["expected_verdict"],
                          cases=[dict(input=c["stdin"], expected_output=c["stdout"], weight="1.00")
                                 for c in groups[sid]["cases"]])
    return specs


def bind_requests(batch):
    specs = inventory()
    require(isinstance(batch, dict) and batch.keys() == specs.keys(), "Expected 20 requests")
    for sid, spec in specs.items():
        req = batch[sid]
        require(req["language"] == spec["language"] and req["source_code"] == spec["source"]
                and req["source_sha256"] == spec["source_sha256"], f"{sid}: request source")
        cases = req["test_cases"]
        ids = [case["test_case_id"] for case in cases]
        require(len(set(ids)) == len(ids) and all(str(UUID(k)) == k for k in ids),
                f"{sid}: case IDs")
        require(cases == [dict(c, test_case_id=i) for c, i in zip(spec["cases"], ids, strict=True)],
                f"{sid}: test cases")
        digest = sha(json.dumps(cases, sort_keys=True, separators=(",", ":")).encode())
        require(digest == req["test_set_hash"], f"{sid}: test set hash")
        spec.update(ids=ids, test_set_hash=digest)
    return specs


def audit_results(specs, lines):
    seen, jobs = {}, set()
    executed = passed = matched = 0
    for n, line in enumerate(lines, 1):
        r = read_json(line)
        sid, job = r["sample_id"], r["job_id"]
        require(sid in specs and sid not in seen, f"Line {n}: duplicate or unknown sample")
        require(isinstance(job, str) and str(UUID(job)) == job and job not in jobs, f"{sid}: job ID")
        jobs.add(job)
        spec = specs[sid]
        require(r["judge_version"] == "native-mvp-smoke" and r["isolate_version"] == "2.7",
                f"{sid}: unexpected Judge or Isolate version")
        require(datetime.fromisoformat(r["time_utc"]).utcoffset() == timedelta(0), f"{sid}: timestamp")
        for key in ("source_sha256", "test_set_hash"):
            require(r[key] == spec[key], f"{sid}: {key}")
        cases = r["test_results"]
        require([c["test_case_id"] for c in cases] == spec["ids"], f"{sid}: case order or IDs")
        verdicts = [c["verdict"] for c in cases]
        ac = verdicts.count("AC")
        require(type(r["total_tests"]) is int and r["total_tests"] == len(cases)
                and type(r["passed_tests"]) is int and r["passed_tests"] == ac, f"{sid}: counts")
        if r["overall_verdict"] == "CE":
            require(set(verdicts) == {"NOT_RUN"}, f"{sid}: CE must skip every case")
        else:
            require(set(verdicts) <= {"AC", "WA", "TLE", "MLE", "RE", "OLE"}, f"{sid}: verdicts")
            first_failure = next((v for v in verdicts if v != "AC"), "AC")
            require(r["overall_verdict"] == first_failure, f"{sid}: overall verdict")
            executed += len(cases)
        passed += ac
        matched += r["overall_verdict"] == spec["expected"]
        seen[sid] = dict(verdict=r["overall_verdict"], expected=spec["expected"], passed=ac,
                         total=len(cases), test_set_hash=spec["test_set_hash"],
                         source_sha256=spec["source_sha256"], evidence_sha256=sha(line.rstrip("\r\n").encode()))
    return dict(scope="SMOKE_ONLY", samples=seen, missing=sorted(specs.keys()-seen.keys()),
                matched_samples=matched, executed_cases=executed, passed_cases=passed)


def write_report(path, report):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as f:
        json.dump(report, f, indent=2, sort_keys=True)
        f.write("\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inputs", type=Path)
    parser.add_argument("results", type=Path, nargs="?")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    try:
        raw = args.inputs.read_bytes()
        require(sha(raw) == PACK_HASH, "Use the original #57 inputs.json")
        specs = bind_requests(read_json(raw))
        if not args.results:
            require(not args.out, "Results required for --out")
            print("20 inputs checked. No Judge results supplied.")
            return 0
        raw_results = args.results.read_bytes()
        report = audit_results(specs, raw_results.decode("utf-8-sig").splitlines())
        report.update(results_sha256=sha(raw_results), inputs_sha256=PACK_HASH)
        if args.out:
            write_report(args.out, report)
        print(f"Received {len(report['samples'])}/20, matched {report['matched_samples']}/20, "
              f"executed {report['executed_cases']}/80, passed {report['passed_cases']}/80")
        for sid, rec in sorted(report["samples"].items()):
            if rec["verdict"] != rec["expected"]:
                print(sid, rec["verdict"])
        if report["missing"]:
            print("Missing:", ", ".join(report["missing"]))
            return 2
        return 0 if report["matched_samples"] == len(specs) else 3
    except (ValueError, OSError, KeyError, TypeError, AttributeError) as exc:
        parser.exit(1, f"Invalid handoff: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())

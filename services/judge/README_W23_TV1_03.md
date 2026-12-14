# W23-TV1-03 - Static Analysis PoC

## 1. Overview

This module provides syntax-based static analysis
for C++ and Python using Tree-sitter.

Submitted source code is parsed only.
It is never compiled, imported, or executed.

This implementation is intended for local PoC
and preliminary integration only.

## 2. Project Structure

    services/judge/
    |-- requirements.txt
    |-- requirements-dev.txt
    |-- src/static_analysis/
    |   |-- __init__.py
    |   |-- analyzer.py
    |   |-- worker.py
    |   |-- runner.py
    |   `-- result.py
    `-- tests/
        |-- fixtures/static_analysis/
        |   |-- sample.cpp
        |   |-- sample.py
        |   |-- expected_cpp.json
        |   `-- expected_python.json
        `-- unit/
            |-- test_static_analysis.py
            `-- test_static_analysis_worker.py

## 3. Environment Setup

Run from the repository root:

    python3 -m venv ~/.venvs/tv1-03
    source ~/.venvs/tv1-03/bin/activate
    python -m pip install -r services/judge/requirements-dev.txt

Python 3.12 and a Linux/WSL environment are recommended.

## 4. Public PoC Entry Point

Use analyze_bounded() from static_analysis.runner.

Run the following from the repository root:

    PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=services/judge/src python - <<'PYTHON'
    import json
    from static_analysis.runner import analyze_bounded

    result = analyze_bounded(
        "int main() { return 0; }",
        "cpp",
    )
    print(json.dumps(result, indent=2))
    PYTHON

Supported language identifiers:

- cpp
- python

Invalid input raises ValueError for the tested
invalid-input cases.

Direct analyze_source() calls are intended for
trusted synthetic development tests only.

## 5. Metric Definitions

### LOC

LOC (Lines of Code) is defined as the number of
nonblank physical source lines, not the number of
executable statements.

Counting rules:

- Comment-only lines are included.
- Lines containing both code and comments are counted once.
- Blank and whitespace-only lines are excluded.
- Multiple statements on the same line are counted once.
- Empty source returns LOC = 0.
- LF and CRLF line endings are supported.

The implementation splits the source using
`source.splitlines()` and counts each line for which
`line.strip()` is nonempty:

    sum(1 for line in source.splitlines() if line.strip())

LOC is calculated directly from the source text and
does not depend on the syntax tree. It is retained
when syntax errors result in a PARTIAL analysis status.

Expected LOC for the existing synthetic fixtures:

| Source | Expected LOC |
| --- | ---: |
| sample.cpp | 17 |
| sample.py | 11 |

Use this definition consistently when preparing
expected metrics for C++ and Python tests.

### Function Count

Counts function_definition nodes in the syntax tree.

Function declarations, calls and lambda expressions
are excluded.

### Maximum Loop Depth

Counts maximum syntactic nesting of supported loop nodes.

Supported loops include for, while, do-while,
range-based for and Python async for.

Function and lambda boundaries reset loop nesting.

Conditional statements and Python comprehensions
are not counted as loops.

## 6. Result Format

The provisional output version is tv1-03-poc-1.

Example:

    {
      "schema_version": "tv1-03-poc-1",
      "language": "cpp",
      "status": "OK",
      "metrics": {
        "loc": 1,
        "function_count": 1,
        "max_loop_depth": 0
      },
      "diagnostics": [],
      "diagnostics_truncated": false,
      "error_code": null
    }

Supported result states:

- OK: Parsing completed without detected syntax errors.
- PARTIAL: Syntax errors were detected. LOC is retained,
  while AST-dependent metrics are null.
- TECHNICAL_ERROR: Analysis failed. Metrics are null.

Diagnostic line and column values are one-based.
Columns represent UTF-8 byte offsets.

This result format is provisional and is not an
approved shared contract.

## 7. Resource Limits

- Source size: 256 KiB in UTF-8 bytes.
- Worker virtual address space: 256 MiB.
- Subprocess timeout: 10 seconds.
- Maximum syntax diagnostics: 100.

The bounded runner launches a separate Python process.

The worker applies RLIMIT_AS before importing
the analysis module.

## 8. Integration Fixtures

Fixture directory:

    services/judge/tests/fixtures/static_analysis/

C++:

- sample.cpp
- expected_cpp.json

Python:

- sample.py
- expected_python.json

All fixtures are synthetic.

## 9. Running Tests

Run from the repository root:

    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONPATH=services/judge/src \
    python -m pytest -q -p no:cacheprovider \
    services/judge/tests

Verified result on 2026-12-10:

    86 passed

This includes 57 TV1-03 tests and 29 TV1-02 tests.

## 10. Security and Scope

- No submitted source execution.
- No compilation of submitted source.
- No real student data in fixtures.
- No network calls are required by the analyzer.
- No private schemas or internal contracts are embedded.
- OS-level network isolation is not implemented.
- Worker environment uses an explicit allowlist.
- Python safe-path mode (-P) is enabled.
- Python user site-packages are disabled.
- Worker working directory is explicitly configured.
- Private contracts are stored outside the repository.
- Timeout handling is tested using both simulation and
  a real synthetic sleeping subprocess.
- Actual parser timeout under a long-running workload
  has not been verified.
- Worker crash handling is tested using simulation.
- Actual memory exhaustion has not been verified.

This module must not be treated as a production
sandbox or an approved integration contract.

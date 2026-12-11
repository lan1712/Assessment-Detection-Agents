"""Unit tests for W23-TV1-03 static analysis PoC."""

import json
from pathlib import Path

import pytest

from static_analysis.analyzer import (
    analyze_source,
    count_loc,
    MAX_SOURCE_BYTES,
    MAX_DIAGNOSTICS,
)

from static_analysis.runner import analyze_bounded


FIXTURE_DIR = (
    Path(__file__).parents[1]
    / "fixtures"
    / "static_analysis"
)


@pytest.mark.parametrize(
    "language,source_file,expected_file",
    [
        ("cpp", "sample.cpp", "expected_cpp.json"),
        ("python", "sample.py", "expected_python.json"),
    ],
)
def test_golden_fixture(language, source_file, expected_file):
    source = (FIXTURE_DIR / source_file).read_text(
        encoding="utf-8"
    )

    expected = json.loads(
        (FIXTURE_DIR / expected_file).read_text(
            encoding="utf-8"
        )
    )

    assert analyze_bounded(source, language) == expected


@pytest.mark.parametrize(
    "source,expected",
    [
        ("", 0),
        (" \n\t\n", 0),
        ("x = 1\n", 1),
        ("# comment\n\nx = 1\n", 2),
        ("a\r\n\r\nb\r\n", 2),
        ("// comment\nint x;\n", 2),
    ],
)
def test_count_loc(source, expected):
    assert count_loc(source) == expected


@pytest.mark.parametrize(
    "language,source,expected",
    [
        ("cpp", "int f() { return 1; }", 1),
        ("cpp", "int f();", 0),
        ("cpp", "void f() {} void g() {}", 2),
        ("cpp", "auto f = []() { return 1; };", 0),
        ("python", "def f():\n    pass\n", 1),
        ("python", "async def f():\n    pass\n", 1),
        ("python", "f = lambda x: x\n", 0),
        ("python", "print(1)\n", 0),
        (
            "python",
            "def f():\n    def g():\n        pass\n",
            2,
        ),
    ],
)
def test_function_count(language, source, expected):
    result = analyze_source(source, language)

    assert result["status"] == "OK"
    assert result["metrics"]["function_count"] == expected


@pytest.mark.parametrize(
    "language,source,expected",
    [
        ("cpp", "void f() {}", 0),
        ("cpp", "void f() { for (;;) {} }", 1),
        ("cpp", "void f() { while (true) {} }", 1),
        ("cpp", "void f() { do {} while (true); }", 1),
        ("cpp", "void f() { for (auto x : a) {} }", 1),
        (
            "cpp",
            "void f() { for (;;) { while (true) {} } }",
            2,
        ),
        (
            "cpp",
            "void f() { for (;;) {} while (true) {} }",
            1,
        ),
        (
            "cpp",
            "void f() { for (;;) { auto g = []() {"
            " while (true) {} }; } }",
            1,
        ),
        ("python", "x = 1\n", 0),
        ("python", "for x in a:\n    pass\n", 1),
        (
            "python",
            "for x in a:\n    while True:\n        pass\n",
            2,
        ),
        ("python", "x = [i for i in a]\n", 0),
        (
            "python",
            "for x in a:\n"
            "    def f():\n"
            "        while True:\n"
            "            pass\n",
            1,
        ),
        (
            "python",
            "async def f():\n"
            "    async for x in a:\n"
            "        pass\n",
            1,
        ),
    ],
)
def test_max_loop_depth(language, source, expected):
    result = analyze_source(source, language)

    assert result["status"] == "OK"
    assert result["metrics"]["max_loop_depth"] == expected


@pytest.mark.parametrize(
    "language,source,loc",
    [
        ("cpp", "int main( {", 1),
        ("python", "def broken(:\n    pass\n", 2),
    ],
)
def test_partial_evidence(language, source, loc):
    result = analyze_bounded(source, language)

    assert result["status"] == "PARTIAL"

    assert result["metrics"] == {
        "loc": loc,
        "function_count": None,
        "max_loop_depth": None,
    }

    assert result["diagnostics"]
    assert result["error_code"] is None


@pytest.mark.parametrize("language", ["cpp", "python"])
def test_empty_source(language):
    result = analyze_bounded("", language)

    assert result["status"] == "OK"
    assert result["metrics"] == {
        "loc": 0,
        "function_count": 0,
        "max_loop_depth": 0,
    }


def test_diagnostics_limit():
    result = analyze_bounded("x = )\n" * 200, "python")

    assert result["status"] == "PARTIAL"
    assert len(result["diagnostics"]) == MAX_DIAGNOSTICS
    assert result["diagnostics_truncated"] is True


@pytest.mark.parametrize(
    "source,language",
    [
        (None, "python"),
        ("print(1)", "java"),
        ("x" * (MAX_SOURCE_BYTES + 1), "python"),
        ("\u00e9" * MAX_SOURCE_BYTES, "python"),
    ],
    ids=[
        "invalid-source-type",
        "unsupported-language",
        "oversized-source",
        "oversized-utf8-source",
    ],
)
def test_invalid_input(source, language):
    with pytest.raises(ValueError):
        analyze_bounded(source, language)

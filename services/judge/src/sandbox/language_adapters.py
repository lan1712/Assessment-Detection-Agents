"""Fixed language command specifications.

All command paths refer to the sandbox environment.
This module never launches processes.
"""

from dataclasses import dataclass
from types import MappingProxyType


@dataclass(frozen=True, slots=True)
class LanguageAdapter:
    language: str
    source_name: str
    artifact_name: str | None
    prepare_argv: tuple[str, ...]
    run_argv: tuple[str, ...]


_ADAPTERS = MappingProxyType({
    "cpp": LanguageAdapter(
        language="cpp",
        source_name="main.cpp",
        artifact_name="main",
        prepare_argv=(
            "/usr/bin/g++",
            "-std=c++17",
            "-O2",
            "/box/main.cpp",
            "-o",
            "/box/main",
        ),
        run_argv=(
            "/box/main",
        ),
    ),
    "python": LanguageAdapter(
        language="python",
        source_name="main.py",
        artifact_name=None,
        prepare_argv=(
            "/usr/bin/python3",
            "-I",
            "-B",
            "-m",
            "py_compile",
            "/box/main.py",
        ),
        run_argv=(
            "/usr/bin/python3",
            "-I",
            "-B",
            "/box/main.py",
        ),
    ),
})


def get_language_adapter(language: str) -> LanguageAdapter:
    if type(language) is not str:
        raise ValueError("Unsupported language")

    try:
        return _ADAPTERS[language]
    except KeyError:
        raise ValueError(
            "Unsupported language"
        ) from None

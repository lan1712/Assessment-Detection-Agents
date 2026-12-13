from dataclasses import FrozenInstanceError

import pytest

from sandbox.language_adapters import get_language_adapter


def test_cpp_adapter():
    adapter = get_language_adapter("cpp")

    assert adapter.source_name == "main.cpp"
    assert adapter.artifact_name == "main"

    assert adapter.prepare_argv == (
        "/usr/bin/g++",
        "-std=c++17",
        "-O2",
        "/box/main.cpp",
        "-o",
        "/box/main",
    )

    assert adapter.run_argv == ("/box/main",)


def test_python_adapter():
    adapter = get_language_adapter("python")

    assert adapter.source_name == "main.py"
    assert adapter.artifact_name is None

    assert adapter.prepare_argv == (
        "/usr/bin/python3",
        "-I",
        "-B",
        "-m",
        "py_compile",
        "/box/main.py",
    )

    assert adapter.run_argv == (
        "/usr/bin/python3",
        "-I",
        "-B",
        "/box/main.py",
    )


@pytest.mark.parametrize(
    "language",
    [
        "java",
        "CPP",
        "python3",
        "",
        None,
        "cpp; echo unsafe",
    ],
)
def test_unsupported_language(language):
    with pytest.raises(ValueError):
        get_language_adapter(language)


@pytest.mark.parametrize("language", ["cpp", "python"])
def test_adapter_is_immutable(language):
    adapter = get_language_adapter(language)

    with pytest.raises(FrozenInstanceError):
        adapter.run_argv = ("/bin/sh",)


@pytest.mark.parametrize("language", ["cpp", "python"])
def test_commands_are_fixed_argument_vectors(language):
    adapter = get_language_adapter(language)

    for argv in (
        adapter.prepare_argv,
        adapter.run_argv,
    ):
        assert isinstance(argv, tuple)
        assert argv[0].startswith("/")
        assert all(type(arg) is str for arg in argv)
        assert "/bin/sh" not in argv
        assert "/bin/bash" not in argv

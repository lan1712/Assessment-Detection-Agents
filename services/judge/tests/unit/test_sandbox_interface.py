"""Synthetic tests for the sandbox backend interface.

No subprocess, compiler or native sandbox invocation.
"""

import inspect

import pytest

from sandbox.interface import SandboxBackend


def test_sandbox_backend_is_abstract():
    assert inspect.isabstract(SandboxBackend)


def test_sandbox_backend_cannot_be_instantiated():
    with pytest.raises(TypeError):
        SandboxBackend()


@pytest.mark.parametrize(
    "method",
    ["prepare", "run", "cleanup"],
)
def test_required_methods_are_abstract(method):
    assert method in SandboxBackend.__abstractmethods__


def test_incomplete_backend_cannot_be_instantiated():
    class IncompleteBackend(SandboxBackend):
        pass

    with pytest.raises(TypeError):
        IncompleteBackend()


def test_backend_requires_cleanup():
    class IncompleteBackend(SandboxBackend):
        def prepare(self, *args, **kwargs):
            raise AssertionError("Must not execute")

        def run(self, *args, **kwargs):
            raise AssertionError("Must not execute")

    with pytest.raises(TypeError):
        IncompleteBackend()


def test_complete_backend_can_be_instantiated():
    class SyntheticBackend(SandboxBackend):
        def prepare(self, *args, **kwargs):
            raise AssertionError("Must not execute")

        def run(self, *args, **kwargs):
            raise AssertionError("Must not execute")

        def cleanup(self, *args, **kwargs):
            raise AssertionError("Must not execute")

    backend = SyntheticBackend()

    assert isinstance(backend, SandboxBackend)


def test_prepare_signature():
    parameters = inspect.signature(
        SandboxBackend.prepare
    ).parameters

    assert list(parameters) == [
        "self",
        "language",
        "source_code",
        "resource_profile",
    ]


def test_prepare_parameters_are_keyword_only():
    parameters = inspect.signature(
        SandboxBackend.prepare
    ).parameters

    for name in (
        "language",
        "source_code",
        "resource_profile",
    ):
        assert (
            parameters[name].kind
            is inspect.Parameter.KEYWORD_ONLY
        )


def test_run_signature():
    parameters = inspect.signature(
        SandboxBackend.run
    ).parameters

    assert list(parameters) == [
        "self",
        "input_data",
    ]

    assert (
        parameters["input_data"].kind
        is inspect.Parameter.KEYWORD_ONLY
    )


def test_cleanup_signature():
    parameters = inspect.signature(
        SandboxBackend.cleanup
    ).parameters

    assert list(parameters) == ["self"]


@pytest.mark.parametrize(
    "method",
    ["prepare", "run"],
)
def test_execution_result_return_annotation(method):
    from execution.models import (
        ExecutionResult,
        PreparationResult,
    )

    signature = inspect.signature(
        getattr(SandboxBackend, method)
    )

    expected = (
        PreparationResult
        if method == "prepare"
        else ExecutionResult
    )

    assert signature.return_annotation is expected


def test_cleanup_return_annotation():
    signature = inspect.signature(
        SandboxBackend.cleanup
    )

    assert signature.return_annotation is None

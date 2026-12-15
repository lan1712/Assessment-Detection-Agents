from unittest.mock import MagicMock

import pytest

import sandbox.native_runtime_factory as mod


@pytest.fixture
def runtime(monkeypatch):
    guard_factory = MagicMock()
    verifier_factory = MagicMock()

    for name in (
        "NativeLinuxOperations",
        "LinuxRuntimeDriver",
        "IsolateRuntimeTransport",
        "IsolateSandboxRunner",
    ):
        monkeypatch.setattr(mod, name, MagicMock())

    factory = mod.NativeRuntimeFactory(
        guard_factory=guard_factory,
        verifier_factory=verifier_factory,
        inode_limit=1024,
    )

    return factory, guard_factory, verifier_factory


@pytest.mark.parametrize("value", [
    None, 0, -1, True, 1.5, "1024",
])
def test_invalid_inode_limit(value):
    with pytest.raises(ValueError):
        mod.NativeRuntimeFactory(
            guard_factory=MagicMock(),
            verifier_factory=MagicMock(),
            inode_limit=value,
        )


@pytest.mark.parametrize("field", [
    "guard_factory", "verifier_factory",
])
def test_missing_dependency(field):
    kwargs = {
        "guard_factory": MagicMock(),
        "verifier_factory": MagicMock(),
        "inode_limit": 1024,
    }

    kwargs[field] = None

    with pytest.raises(ValueError):
        mod.NativeRuntimeFactory(**kwargs)


def test_complete_runtime_chain(runtime):
    factory, guard_factory, verifier_factory = runtime

    result = factory()

    guard_factory.assert_called_once_with()
    verifier_factory.assert_called_once_with()

    mod.NativeLinuxOperations.assert_called_once_with(
        verifier=verifier_factory.return_value,
    )

    mod.LinuxRuntimeDriver.assert_called_once_with(
        guard=guard_factory.return_value,
        operations=mod.NativeLinuxOperations.return_value,
        inode_limit=1024,
    )

    mod.IsolateRuntimeTransport.assert_called_once_with(
        driver=mod.LinuxRuntimeDriver.return_value,
    )

    mod.IsolateSandboxRunner.assert_called_once_with(
        transport=mod.IsolateRuntimeTransport.return_value,
    )

    assert result is mod.IsolateSandboxRunner.return_value


def test_fresh_runtime_per_submission(runtime):
    factory, guard_factory, verifier_factory = runtime

    first = MagicMock()
    second = MagicMock()

    mod.IsolateSandboxRunner.side_effect = [
        first, second,
    ]

    assert factory() is first
    assert factory() is second

    assert guard_factory.call_count == 2
    assert verifier_factory.call_count == 2

    assert mod.LinuxRuntimeDriver.call_count == 2
    assert mod.IsolateRuntimeTransport.call_count == 2


def test_verifier_factory_failure(runtime):
    factory, _, verifier_factory = runtime

    verifier_factory.side_effect = RuntimeError(
        "Verifier unavailable"
    )

    with pytest.raises(RuntimeError):
        factory()

    mod.LinuxRuntimeDriver.assert_not_called()
    mod.IsolateSandboxRunner.assert_not_called()


def test_guard_factory_failure(runtime):
    factory, guard_factory, _ = runtime

    guard_factory.side_effect = RuntimeError(
        "Guard unavailable"
    )

    with pytest.raises(RuntimeError):
        factory()

    mod.LinuxRuntimeDriver.assert_not_called()
    mod.IsolateSandboxRunner.assert_not_called()


def test_operations_failure(runtime):
    factory, _, _ = runtime

    mod.NativeLinuxOperations.side_effect = ValueError(
        "Invalid verifier"
    )

    with pytest.raises(ValueError):
        factory()

    mod.IsolateRuntimeTransport.assert_not_called()
    mod.IsolateSandboxRunner.assert_not_called()


def test_driver_failure_has_no_fallback(runtime):
    factory, _, _ = runtime

    mod.LinuxRuntimeDriver.side_effect = RuntimeError(
        "Driver unavailable"
    )

    with pytest.raises(RuntimeError):
        factory()

    mod.IsolateRuntimeTransport.assert_not_called()
    mod.IsolateSandboxRunner.assert_not_called()

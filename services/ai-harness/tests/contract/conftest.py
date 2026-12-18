"""Local Uvicorn server for the Node integration tests."""
from contextlib import contextmanager
import socket
from threading import Thread
from time import monotonic, sleep

import pytest
import uvicorn


@pytest.fixture
def loopback_server():
    @contextmanager
    def serve(app):
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            config = uvicorn.Config(app, access_log=False, log_level="error", ws="none")
            server = uvicorn.Server(config)
            thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
            thread.start()
            try:
                timeout = monotonic() + 10
                while thread.is_alive() and not server.started and monotonic() < timeout:
                    sleep(0.02)
                assert server.started
                yield sock.getsockname()[1]
            finally:
                server.should_exit = True
                thread.join(10)
                assert not thread.is_alive()

    return serve

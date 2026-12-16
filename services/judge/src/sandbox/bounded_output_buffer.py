class BoundedOutputBuffer:
    """Retain a bounded byte prefix and sticky overflow state."""

    __slots__ = ("_limit", "_data", "_overflow")

    def __init__(self, limit: int):
        if type(limit) is not int or limit <= 0:
            raise ValueError("limit must be a positive integer")

        self._limit = limit
        self._data = bytearray()
        self._overflow = False

    @property
    def data(self) -> bytes:
        return bytes(self._data)

    @property
    def overflow(self) -> bool:
        return self._overflow

    def feed(self, chunk: bytes) -> None:
        if not isinstance(chunk, bytes):
            raise TypeError("chunk must be bytes")

        remaining = self._limit - len(self._data)

        if len(chunk) > remaining:
            self._overflow = True

        if remaining > 0:
            self._data.extend(
                memoryview(chunk)[:remaining]
            )

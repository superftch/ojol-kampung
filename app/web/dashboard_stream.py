"""Shared dashboard payloads for the SSE live stream.

Every open dashboard tab polls the server every couple of seconds. Building the
payload reads status files and SQLite for every account, so tabs of the same
user share one build per interval instead of each rebuilding it.
"""

import asyncio
import time
from collections.abc import Callable, Hashable

STREAM_INTERVAL_SEC = 2.0
# Unchanged payloads are still re-sent this often so time-based UI states
# (stale scans, countdown resync) keep refreshing like before.
STREAM_RESEND_SEC = 15.0
# Keys idle this long (all their streams closed) are dropped.
_IDLE_EVICT_SEC = 60.0


class DashboardStreamCache:
    """Builds each key's serialized payload at most once per interval."""

    def __init__(
        self,
        ttl: float = STREAM_INTERVAL_SEC * 0.9,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._ttl = ttl
        self._clock = clock
        self._generation = 0
        self._entries: dict[Hashable, tuple[float, str]] = {}
        self._locks: dict[Hashable, asyncio.Lock] = {}

    def invalidate(self) -> None:
        """Drop every cached payload, including builds still in flight."""
        self._generation += 1
        self._entries.clear()

    async def get(self, key: Hashable, build: Callable[[], str]) -> str:
        self._evict_idle()
        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            entry = self._entries.get(key)
            if entry is not None and self._clock() - entry[0] < self._ttl:
                return entry[1]
            # Rebuild once if a write invalidated the cache mid-build, so a payload
            # from before the write is not pushed over fresher client state.
            for _ in range(2):
                generation = self._generation
                body = await asyncio.to_thread(build)
                if generation == self._generation:
                    self._entries[key] = (self._clock(), body)
                    break
            return body

    def _evict_idle(self) -> None:
        now = self._clock()
        for key, (built_at, _body) in list(self._entries.items()):
            if now - built_at > _IDLE_EVICT_SEC:
                del self._entries[key]
        for key, lock in list(self._locks.items()):
            if key not in self._entries and not lock.locked():
                del self._locks[key]

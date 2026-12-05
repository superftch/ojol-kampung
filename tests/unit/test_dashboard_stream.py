import asyncio

from app.web.dashboard_stream import DashboardStreamCache


class FakeClock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


async def test_tabs_of_same_user_share_one_build_per_interval():
    clock = FakeClock()
    cache = DashboardStreamCache(ttl=1.8, clock=clock)
    builds = []

    def build() -> str:
        builds.append(1)
        return f"payload-{len(builds)}"

    first, second = await asyncio.gather(cache.get("u1", build), cache.get("u1", build))
    assert first == second == "payload-1"
    assert len(builds) == 1

    clock.now += 2.0
    assert await cache.get("u1", build) == "payload-2"


async def test_write_during_build_forces_fresh_payload():
    cache = DashboardStreamCache(ttl=10, clock=FakeClock())
    state = {"value": "before"}
    builds = []

    def build() -> str:
        builds.append(state["value"])
        if len(builds) == 1:
            # A POST lands while the first build is still reading old state.
            state["value"] = "after"
            cache.invalidate()
        return state["value"] if len(builds) > 1 else "before"

    assert await cache.get("u1", build) == "after"
    assert await cache.get("u1", build) == "after"
    assert len(builds) == 2


async def test_invalidate_drops_cached_payload():
    cache = DashboardStreamCache(ttl=10, clock=FakeClock())
    assert await cache.get("u1", lambda: "old") == "old"
    cache.invalidate()
    assert await cache.get("u1", lambda: "new") == "new"


async def test_idle_keys_are_evicted():
    clock = FakeClock()
    cache = DashboardStreamCache(ttl=1, clock=clock)
    await cache.get("gone", lambda: "x")
    clock.now += 120
    await cache.get("live", lambda: "y")
    assert set(cache._entries) == {"live"}
    assert set(cache._locks) == {"live"}


async def test_users_never_share_payloads():
    cache = DashboardStreamCache(ttl=10, clock=FakeClock())
    assert await cache.get("u1", lambda: "one") == "one"
    assert await cache.get("u2", lambda: "two") == "two"

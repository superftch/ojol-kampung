import asyncio
import contextlib
import os
import socket
import time
from pathlib import Path

import pytest

from app.core.config import load_settings
from app.core.models import ROOT, ShopPreview, Snapshot


def pytest_configure(config):
    if os.environ.get("OJOL_TEST_ISOLATED") != "1" or os.environ.get("OJOL_TEST_ENV_FILE") != str(
        ROOT / ".env.testing"
    ):
        raise pytest.UsageError("Wajib scripts/test.py dengan .env.testing terisolasi")
    effective = load_settings(ROOT / ".env.testing")
    if (
        effective.env != "testing"
        or effective.operator_authorized
        or not Path(os.environ["HOME"]).is_relative_to(ROOT / ".local/testing")
    ):
        raise pytest.UsageError("Konfigurasi test efektif tidak terisolasi")
    if any(
        key.endswith(("API_KEY", "TOKEN"))
        or key in {"BU_CDP_URL", "BU_CDP_WS", "DATABASE_URL", "GOOGLE_APPLICATION_CREDENTIALS"}
        for key in os.environ
    ):
        raise pytest.UsageError("Kredensial/target layanan bocor ke test")


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    original = socket.socket.connect

    def connect(sock, address):
        if sock.family in (socket.AF_INET, socket.AF_INET6):
            raise AssertionError("Test tidak boleh mengakses jaringan")
        return original(sock, address)

    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(
        socket, "create_connection", lambda *a, **kw: pytest.fail("Network dilarang")
    )


class _ModuleProxy:
    """Forward every attribute to `base` except the explicit overrides."""

    def __init__(self, base, **overrides):
        self._base = base
        self.__dict__.update(overrides)

    def __getattr__(self, name):
        return getattr(self._base, name)


class VirtualClock:
    """Virtual time for the worker Controller: waits advance a clock instead of sleeping.

    Only `app.modules.worker.controller` sees it (its `asyncio`/`time` globals are proxied), so
    the controller's deadlines, polls, verify loops and human pauses keep their exact logic
    while test code and other modules still use real time.

    `wait_for` gives the awaitable one loop tick, then times out and advances the clock: it is
    only valid for the controller's `wait_for(self.cancel.wait(), ...)` pauses. Do not mark a
    test whose fake UI or other awaitables need real time to elapse inside a controller wait.
    A test that monkeypatches `<module>.asyncio.sleep` while marked patches only that module's
    proxy, not the global `asyncio`.
    """

    def __init__(self):
        self.offset = 0.0
        self._sleep = asyncio.sleep
        self._monotonic = time.monotonic

    def monotonic(self):
        return self._monotonic() + self.offset

    async def sleep(self, delay, result=None):
        self.offset += max(0.0, delay)
        await self._sleep(0)
        return result

    async def wait_for(self, awaitable, timeout):
        task = asyncio.ensure_future(awaitable)
        if timeout is None:
            return await task
        await self._sleep(0)  # let an already-satisfied wait (e.g. a set Event) finish
        if task.done():
            return task.result()
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
        self.offset += max(0.0, timeout)
        raise TimeoutError


@pytest.fixture
def virtual_clock(monkeypatch):
    """Opt-in (`@pytest.mark.usefixtures("virtual_clock")`) for Controller tests whose real
    waits (human pauses of 10-60 s, 0.25 s countdown polls, 0.75 s verify polls) dominate."""
    from app.integrations.kampung import trip_orders
    from app.modules.ledger import reconciliation
    from app.modules.worker import controller

    clock = VirtualClock()
    virtual_asyncio = _ModuleProxy(asyncio, sleep=clock.sleep, wait_for=clock.wait_for)
    monkeypatch.setattr(controller, "asyncio", virtual_asyncio)
    monkeypatch.setattr(controller, "time", _ModuleProxy(time, monotonic=clock.monotonic))
    # Fixed settle pauses only (no deadlines): reconciliation re-reads, ojol tawar minigame.
    monkeypatch.setattr(reconciliation, "asyncio", _ModuleProxy(asyncio, sleep=clock.sleep))
    monkeypatch.setattr(trip_orders, "asyncio", _ModuleProxy(asyncio, sleep=clock.sleep))
    return clock


@pytest.fixture
def settings(tmp_path):
    original = load_settings(ROOT / ".env.testing")
    return original.model_copy(update={"runtime_dir": tmp_path})


@pytest.fixture
def state():
    return Snapshot(
        wallet="35.68",
        fuel=72,
        condition=97,
        data=46,
        phase="idle",
        buttons=["🔎 Cari order"],
        history=["17.14 A → B · +0,704"],
    )


@pytest.fixture
def shop_preview():
    def make(products):
        return ShopPreview(
            id="00000000-0000-4000-8000-000000000001",
            plot_id="K22-U07",
            name="Konter fixture",
            category="konter-pulsa",
            distance_squared=0,
            products=products,
        )

    return make


def seed_legacy_account(registry, owner: int = 111):
    registry.set_owner_access(owner)
    account = registry.create(owner, "Utama")
    with registry.db() as db:
        db.execute("UPDATE accounts SET legacy=1 WHERE id=?", (account["id"],))
    return registry.get(account["id"])

"""Schedules and monitors workers across authorized game accounts."""

from __future__ import annotations

import asyncio
import contextlib
import time
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import TYPE_CHECKING

from app.core.locks import running
from app.core.storage import status_record
from app.modules.jobs.sniper import load_sniper_config, load_sniper_state, run_job_sniper_once
from app.modules.land.sniper import (
    load_land_sniper_config,
    load_land_sniper_state,
    run_land_sniper_once,
)
from app.modules.notifications.service import queue_error, queue_notice
from app.modules.worker.capacity import WorkerCapacityError, worker_capacity_error
from app.modules.worker.maintenance import held_window
from app.modules.worker.ojol_jitter import is_ojol_jitter_active
from app.modules.worker.service import WORKER_SHUTDOWN
from app.modules.worker.settings import auto_flags, should_maintain_online_presence

if TYPE_CHECKING:
    from app.modules.worker.fleet import MultiAccountService


class FleetSupervisor:
    def __init__(self, fleet: MultiAccountService) -> None:
        self.fleet = fleet
        self.closing = False
        self.tasks: list[asyncio.Task[None]] = []
        self._last_presence_mono = 0.0
        self._sniper_next_check_ts: dict[str, float] = {}
        self._land_sniper_next_check_ts: dict[str, float] = {}
        # In-flight sniper runs keyed by (cache id, account id); a Job Sniper burst can
        # poll for up to ~90s, so runs never block the supervise loop or other accounts.
        self._sniper_runs: dict[tuple[int, str], asyncio.Task] = {}

    def account_running(self, account) -> bool:
        service = self.fleet.services.get(account["id"])
        process = service.worker if service else None
        directory = self.fleet.registry.runtime_directory(account)
        return bool(
            (process and process.returncode is None)
            or ((directory / "run.lock").is_file() and running(directory))
        )

    def active_workers(self, owner=None) -> int:
        return sum(self.account_running(account) for account in self.fleet.registry.list(owner))

    def capacity_error(self, owner):
        return worker_capacity_error(self.fleet.registry, owner, self.active_workers)

    async def resume_workers(self) -> None:
        if (
            self.closing
            or not self.fleet.settings.auto_start
            or self.fleet.settings.env == "testing"
            or (self.fleet.settings.tunnel_enabled and not self.fleet.tunnel.is_alive())
        ):
            return
        async with self.fleet.lock:
            if held_window(self.fleet.maintenance_file):
                return
            owners = {row["id"]: row["owner"] for row in self.fleet.registry.list()}
            for service in list(self.fleet.services.values()):
                if not service.auto_start_pending:
                    continue
                if (
                    not self.fleet.registry.allowed(owners.get(service.account_id))
                    or (service.settings.runtime_dir / "STOP").exists()
                ):
                    service.auto_start_pending = False
                    continue
                if (service.worker and service.worker.returncode is None) or running(
                    service.settings.runtime_dir
                ):
                    service.auto_start_pending = False
                    continue
                if self.capacity_error(owners[service.account_id]):
                    continue
                service.auto_start_pending = False
                action = "Tekan Import Cookie, lalu Jalankan Ojol."
                try:
                    from app.integrations.kampung.session_transfer import parse_cookie_input

                    parse_cookie_input(
                        (service.settings.runtime_dir / "http-session.json").read_text()
                    )
                    flags = auto_flags(service.settings.runtime_dir)
                    if not any(flags.values()):
                        continue
                    action = (
                        "Minta admin memeriksa izin operator dan status server, lalu tekan Jalankan Ojol."
                        if flags.get("ojol")
                        else "Minta admin memeriksa izin operator dan status server, lalu tekan Jalankan Kebutuhan."
                    )
                    await service.command("run", auto_start=True)
                except WorkerCapacityError:
                    continue
                except Exception as exc:
                    queue_error(
                        service.settings,
                        exc,
                        "worker.auto_start",
                        {"tindakan": action, "account_id": service.account_id},
                    )

    async def maintain_online_presence(self) -> None:
        """Periodically refresh online presence for every account so all accounts remain online."""
        if self.closing or self.fleet.settings.env == "testing":
            return
        now_mono = time.monotonic()
        if now_mono - self._last_presence_mono < 30:
            return
        self._last_presence_mono = now_mono
        for row in self.fleet.registry.list():
            if not self.fleet.registry.allowed(row["owner"]):
                continue
            service = self.fleet.service(row["id"])
            directory = service.settings.runtime_dir
            if not (directory / "http-session.json").is_file():
                continue
            if is_ojol_jitter_active(directory):
                continue
            try:
                flags = auto_flags(directory)
            except ValueError:
                continue
            if not should_maintain_online_presence(flags):
                continue
            _data, status_updated = status_record(directory / "status.json")
            _online_data, online_updated = status_record(directory / "online-status.json")
            latest_touch = max(
                status_updated / 1e9 if status_updated else 0,
                online_updated / 1e9 if online_updated else 0,
            )
            is_worker_active = (service.worker and service.worker.returncode is None) or running(
                directory
            )
            if is_worker_active and (time.time() - latest_touch < 35):
                continue
            with contextlib.suppress(Exception):
                await service.fetch_online_status()

    async def _run_sniper_cycle(
        self,
        *,
        next_check_cache: dict[str, float],
        load_config: Callable,
        load_state: Callable,
        run_once: Callable,
    ) -> None:
        """Run scheduled sniper checks for accounts with that sniper enabled."""
        if self.closing or self.fleet.settings.env == "testing":
            return
        for row in self.fleet.registry.list():
            now_ts = time.time()
            next_ts = next_check_cache.get(row["id"])
            # Not due yet: skip before the per-account SQLite and file reads below,
            # which would otherwise run for every account on each 2s tick.
            if next_ts is not None and now_ts < next_ts:
                continue
            if not self.fleet.registry.allowed(row["owner"]):
                continue
            service = self.fleet.service(row["id"])
            directory = service.settings.runtime_dir
            if not (directory / "http-session.json").is_file():
                continue
            cfg = load_config(directory)
            if not cfg.get("enabled"):
                continue
            if next_ts is None:
                st = load_state(directory)
                next_iso = st.get("next_check_at")
                if next_iso:
                    with contextlib.suppress(ValueError, TypeError):
                        next_ts = datetime.fromisoformat(
                            str(next_iso).replace("Z", "+00:00")
                        ).timestamp()
                        next_check_cache[row["id"]] = next_ts
            if next_ts is not None and now_ts < next_ts:
                continue
            key = (id(next_check_cache), row["id"])
            inflight = self._sniper_runs.get(key)
            if inflight is not None and not inflight.done():
                continue
            self._sniper_runs[key] = asyncio.create_task(
                self._run_sniper_account(
                    next_check_cache, row["id"], run_once, directory, service.settings, now_ts
                )
            )

    async def _run_sniper_account(
        self,
        next_check_cache: dict[str, float],
        account_id: str,
        run_once: Callable,
        directory,
        settings,
        now_ts: float,
    ) -> None:
        with contextlib.suppress(Exception):
            res = await run_once(directory, settings=settings)
            if res.get("next_check_epoch") is not None:
                next_check_cache[account_id] = float(res["next_check_epoch"])
            elif not res.get("checked"):
                # Outside active schedule window: re-evaluate every 60s without hitting game API.
                next_check_cache[account_id] = now_ts + 60.0
            else:
                next_check_cache.pop(account_id, None)

    async def run_job_sniper_cycle(self) -> None:
        """Run scheduled Job Sniper checks for accounts with Job Sniper enabled."""
        await self._run_sniper_cycle(
            next_check_cache=self._sniper_next_check_ts,
            load_config=load_sniper_config,
            load_state=load_sniper_state,
            run_once=run_job_sniper_once,
        )

    async def run_land_sniper_cycle(self) -> None:
        """Run scheduled Land Sniper checks for accounts with Land Sniper enabled."""
        await self._run_sniper_cycle(
            next_check_cache=self._land_sniper_next_check_ts,
            load_config=load_land_sniper_config,
            load_state=load_land_sniper_state,
            run_once=run_land_sniper_once,
        )

    async def supervise(self) -> None:
        while not self.closing:
            await self.resume_workers()
            await self.maintain_online_presence()
            await self.run_job_sniper_cycle()
            await self.run_land_sniper_cycle()
            if self.fleet.tunnel.take_exit() is not None:
                queue_error(
                    self.fleet.control_settings,
                    RuntimeError("Cloudflared berhenti"),
                    "tunnel.process_exit",
                )
                for service in list(self.fleet.services.values()):
                    await service.stop_worker()
            await asyncio.sleep(2)

    async def guard_task(self, operation: Callable[[], Awaitable[None]], stage: str) -> None:
        try:
            await operation()
        except Exception as exc:
            queue_error(self.fleet.control_settings, exc, stage)
            await asyncio.gather(
                *(s.stop_worker() for s in self.fleet.services.values()), return_exceptions=True
            )

    async def prepare(self) -> None:
        for row in self.fleet.registry.list():
            if self.fleet.registry.allowed(row["owner"]):
                service = self.fleet.service(row["id"])
                await self.fleet.ensure_started(service)
                if self.fleet.settings.env == "testing":
                    continue
                directory = service.settings.runtime_dir
                marker = directory / WORKER_SHUTDOWN
                has_session = (directory / "http-session.json").is_file()
                if (service.worker and service.worker.returncode is None) or running(directory):
                    # Worker is already active (e.g. in separate worker container) - do not disturb it.
                    marker.unlink(missing_ok=True)
                    continue
                if self.fleet.settings.auto_start and has_session:
                    # A new boot deliberately starts all eligible accounts, including previously stopped ones.
                    service.auto_start_pending = True
                    (directory / "STOP").unlink(missing_ok=True)
                    message = (
                        "♻️ Aplikasi kembali aktif\n\nBot menyiapkan akun setelah startup/restart "
                        "Docker. Aktivitas dilanjutkan setelah sesi dan status game diperiksa."
                    )
                    if maintenance := held_window(self.fleet.maintenance_file):
                        message += "\n\n" + maintenance.message()
                    queue_notice(service.settings, message)
                elif self.fleet.settings.auto_start or marker.exists():
                    action = "Jalankan Ojol" if has_session else "Import Cookie, lalu Jalankan Ojol"
                    reason = (
                        "sesi game belum terhubung"
                        if not has_session
                        else "mulai otomatis dimatikan"
                    )
                    queue_notice(
                        service.settings,
                        f"⚠️ Akun belum berjalan karena {reason}.\n\nTekan {action}.",
                    )
                marker.unlink(missing_ok=True)

    async def start(self) -> None:
        await self.resume_workers()
        self.tasks.append(
            asyncio.create_task(self.guard_task(self.supervise, "management.supervise"))
        )

    async def close(self) -> None:
        self.closing = True
        sniper_runs = list(self._sniper_runs.values())
        for task in [*self.tasks, *sniper_runs]:
            task.cancel()
        await asyncio.gather(*self.tasks, *sniper_runs, return_exceptions=True)

from datetime import datetime
from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.core.models import Product, Settings, SleepSchedule, Snapshot
from app.modules.worker.planner import decimal_id, next_step, parse_snapshot, select_shop


@pytest.mark.parametrize(
    ("server_now", "boundary"),
    [
        ("2026-11-12T14:59:59+00:00", "2026-11-12T22:00:00+07:00"),
        ("2026-11-12T15:00:00+00:00", "2026-11-13T05:00:00+07:00"),
        ("2026-11-12T21:59:59+00:00", "2026-11-13T05:00:00+07:00"),
        ("2026-11-12T22:00:00+00:00", "2026-11-13T22:00:00+07:00"),
        ("2026-11-12T00:30:00+07:00", "2026-11-12T05:00:00+07:00"),
        ("2026-11-12T23:59:59+07:00", "2026-11-13T05:00:00+07:00"),
    ],
)
def test_sleep_boundaries_follow_server_time_in_wib_across_midnight(server_now, boundary):
    schedule = SleepSchedule(auto=True, start=1320, end=300, in_schedule=False)
    assert schedule.next_transition(datetime.fromisoformat(server_now)) == datetime.fromisoformat(
        boundary
    )
    assert (
        schedule.model_copy(update={"auto": False}).next_transition(
            datetime.fromisoformat(server_now)
        )
        is None
    )


def test_sleep_boundaries_use_account_hours_and_allow_daytime_schedule():
    schedule = SleepSchedule(auto=True, start=480, end=960, in_schedule=True)
    assert schedule.next_transition(
        datetime.fromisoformat("2026-11-12T10:00:00+07:00")
    ) == datetime.fromisoformat("2026-11-12T16:00:00+07:00")


@pytest.mark.parametrize(
    ("server_now", "boundary"),
    [
        ("2026-11-12T01:59:59+07:00", "2026-11-12T02:00:00+07:00"),
        ("2026-11-12T02:00:00+07:00", "2026-11-12T05:00:00+07:00"),
        ("2026-11-12T02:51:56.013+07:00", "2026-11-12T05:00:00+07:00"),
        ("2026-11-12T05:00:00+07:00", "2026-11-13T02:00:00+07:00"),
    ],
)
def test_live_account_sleep_hours_have_exact_server_boundaries(server_now, boundary):
    schedule = SleepSchedule(auto=True, start=120, end=300, in_schedule=True)
    assert schedule.next_transition(datetime.fromisoformat(server_now)) == datetime.fromisoformat(
        boundary
    )


@pytest.mark.parametrize(
    ("text", "expected"), [("0,704", "0.704"), ("1.234,56", "1234.56"), ("100", "100")]
)
def test_indonesian_numbers(text, expected):
    assert decimal_id(text) == Decimal(expected)


@pytest.mark.parametrize("text", ["1e4", "NaN", "1,2,3", "-1", "1.2", "0;alert(1)"])
def test_ambiguous_numbers_rejected(text):
    with pytest.raises(ValueError):
        decimal_id(text)


def test_real_dom_shape_and_countdown():
    raw = {
        "text": "Antar penumpang",
        "wallet": "🪙 35,68 koin",
        "tiles": {"Bensin": "72%", "Kondisi": "97%", "Kuota HP": "46%", "Hasil hari ini": "2,052"},
        "buttons": [{"text": "🛵 Mengantar… 2:14", "disabled": True}],
        "trip": "Antar A → B",
    }
    state = parse_snapshot(raw)
    assert state.remaining_seconds == 134 and state.phase == "delivering"
    assert state.data == 46 and state.today_income == Decimal("2.052")
    raw["buttons"] = [{"text": "✅ Sampai! Terima ongkos", "disabled": False}]
    assert parse_snapshot(raw).phase == "complete"
    raw["buttons"] = [{"text": "⏳ Mencari…", "disabled": True}]
    assert parse_snapshot(raw).phase == "searching"


def test_busy_search_waits_without_duplicate_click(state, settings):
    searching = state.model_copy(update={"phase": "searching", "buttons": ["⏳ Mencari…"]})
    step = next_step(searching, settings)
    assert step.action == "wait" and step.wait_seconds == 2


def test_sleeping_notice_overrides_visible_search_and_prevents_spending(settings):
    raw = {
        "text": "Kamu sedang tidur. Tekan ☀ Bangun dulu.\n📲 Cari order",
        "wallet": "🪙 45,09 koin",
        "tiles": {"Bensin": "48%", "Kondisi": "71%", "Kuota HP": "57%"},
        "buttons": [{"text": "📲 Cari order", "disabled": False}],
    }
    snapshot = parse_snapshot(raw)
    assert snapshot.phase == "sleeping"
    step = next_step(snapshot, settings)
    assert step.action == "wait" and "tidur" in step.reason
    assert step.wait_seconds == settings.idle_poll_seconds
    assert next_step(snapshot.model_copy(update={"phase": "idle"}), settings).action == "wait"
    raw["text"] = "Bisa narik di luar jam kerja dan saat tidak tidur."
    assert parse_snapshot(raw).phase == "idle"


def test_delivering_waits_before_any_replenishment(state, settings):
    state = state.model_copy(update={"phase": "delivering", "remaining_seconds": 175, "fuel": 1})
    step = next_step(state, settings)
    assert step.action == "wait" and step.wait_seconds == 176


def test_60_percent_is_not_below_threshold(state, settings):
    for resource in ("fuel", "condition", "data"):
        state = state.model_copy(update={resource: 60})
    assert next_step(state, settings).action == "search"
    state = state.model_copy(update={"fuel": 59})
    assert next_step(state, settings).resource == "fuel"


def test_kuota_hp_is_data_not_daily_job_quota(state, settings):
    assert next_step(state, settings).resource == "data"


def product(name, price, resource, gain, enabled=True):
    return Product(name=name, price=price, effects={resource: gain}, row_text=name, enabled=enabled)


@pytest.fixture
def select_product(shop_preview):
    def select(state, resource, products, settings, spent):
        selection, _ = select_shop(state, resource, [shop_preview(products)], settings, spent)
        return selection[1] if selection else None

    return select


def test_economical_data_replenishment(state, settings, select_product):
    products = [product("Isi pulsa", "0.5", "data", 40), product("Paket data", "1", "data", 60)]
    plan = select_product(state, "data", products, settings, Decimal(0))
    assert plan.product.name == "Isi pulsa"
    assert plan.projected_percent == 86 and plan.total_cost == Decimal("0.5")


def test_only_motor_fuel_not_solar_or_electric(state, settings, select_product):
    state = state.model_copy(update={"fuel": 30})
    products = [
        product("Isi Solar (mobil)", "0.1", "fuel", 80),
        product("Isi Pertalite", "1", "fuel", 60),
        product("Isi Pertamax", "1.5", "fuel", 100),
    ]
    plan = select_product(state, "fuel", products, settings, Decimal(0))
    assert plan.product.name == "Isi Pertalite"


def test_capacity_waste_accounted(state, settings, select_product, shop_preview):
    state = state.model_copy(update={"fuel": 59})
    products = [
        product("Isi Pertalite", "1", "fuel", 60),
        product("Isi Pertamax", "1.5", "fuel", 100),
    ]
    assert select_product(state, "fuel", products, settings, Decimal(0)) is None
    assert select_shop(state, "fuel", [shop_preview(products)], settings, Decimal(0)) == (
        None,
        True,
    )
    assert (
        next_step(state.model_copy(update={"data": 80}), settings, deferred={"fuel"}).action
        == "search"
    )
    plan = select_product(
        state.model_copy(update={"fuel": 40}), "fuel", products, settings, Decimal(0)
    )
    assert plan.product.name == "Isi Pertalite" and plan.projected_percent == 100


def test_no_purchase_can_overflow(state, settings, select_product):
    catalogs = {
        "fuel": [
            product("Isi Pertalite", "1", "fuel", 60),
            product("Isi Pertamax", "1.5", "fuel", 100),
        ],
        "condition": [
            product("Tambal ban", "0.5", "condition", 25),
            product("Servis motor", "1.5", "condition", 60),
        ],
        "data": [product("Isi pulsa", "0.5", "data", 40), product("Paket data", "1", "data", 60)],
    }
    for resource, products in catalogs.items():
        for current in range(60):
            sample = state.model_copy(update={resource: current})
            plan = select_product(sample, resource, products, settings, Decimal(0))
            if plan:
                assert (
                    plan.projected_percent
                    == current + plan.quantity * plan.product.effects[resource]
                )
                assert plan.projected_percent <= 100


def test_workshop_best_value_is_tire_patch(state, settings, select_product):
    state = state.model_copy(update={"condition": 59})
    products = [
        product("Tambal ban", "0.5", "condition", 25),
        product("Isi angin", "0.2", "condition", 5),
        product("Ganti oli", "1", "condition", 40),
    ]
    plan = select_product(state, "condition", products, settings, Decimal(0))
    assert plan.product.name == "Tambal ban" and plan.projected_percent == 84


def test_budget_reserve_price_disabled(state, settings, select_product):
    settings = settings.model_copy(update={"max_spend": Decimal(10), "min_balance": Decimal(5)})
    products = [product("Isi pulsa", "0.5", "data", 40)]
    assert select_product(state, "data", products, settings, Decimal("9.6")) is None
    poor = state.model_copy(update={"wallet": Decimal("5.5")})
    assert select_product(poor, "data", products, settings, Decimal(0)) is None
    products[0] = products[0].model_copy(update={"enabled": False})
    assert select_product(state, "data", products, settings, Decimal(0)) is None


def test_multi_unit_plan_never_assumes_one_click_sufficient(state, settings, select_product):
    state = state.model_copy(update={"data": 5})
    plan = select_product(
        state, "data", [product("Isi pulsa", "0.5", "data", 40)], settings, Decimal(0)
    )
    assert plan.quantity == 2 and plan.total_cost == 1 and plan.projected_percent == 85


def test_unknown_and_invalid_stop(state, settings):
    assert next_step(state.model_copy(update={"phase": "unknown"}), settings).action == "stop"
    with pytest.raises(ValidationError):
        Snapshot(wallet="NaN", fuel=72, condition=97, data=46, phase="idle")
    with pytest.raises(ValidationError):
        Snapshot(wallet=1, fuel=101, condition=97, data=46, phase="idle")
    with pytest.raises(ValidationError):
        Settings(env="testing", operator_authorized=True)


@pytest.mark.parametrize(
    ("need", "value", "offers", "expected"),
    [
        ("makan", 25, [("Nasi", "1.5", 35), ("Mi", "0.4", 20)], "Mi"),
        ("rumah", 25, [("Cat", "2", 40), ("Pipa", "0.8", 20)], "Pipa"),
        ("kesehatan", 55, [("Obat", "0.8", 20), ("Plester", "0.2", 5)], "Plester"),
        ("penampilan", 40, [("Potong", "1", 60), ("Cukur", "0.5", 30)], "Cukur"),
        ("makan", 55, [("Soto", "0.7", 35), ("Besar", "1.5", 100)], "Soto"),
        ("fisik", 25, [("Gratis kecil", "0", 20), ("Gratis besar", "0", 50)], "Gratis besar"),
    ],
)
def test_need_value_saves_coins_counts_capacity_and_handles_free_facilities(
    state, settings, shop_preview, need, value, offers, expected
):
    from app.modules.worker.planner import select_need

    products = [
        Product(name=name, price=price, effects={need: gain}, row_text=name, enabled=True)
        for name, price, gain in offers
    ]
    shop = shop_preview(products).model_copy(
        update={
            "name": "Akademis.ai fixture",
            "category": "fasum" if need == "fisik" else "restoran",
        }
    )
    snapshot = state.model_copy(update={"needs": {need: value}})
    selected = select_need(snapshot, need, [shop], settings, Decimal(0), {})
    assert selected is not None
    _, plan = selected
    assert plan.product.name == expected
    assert (
        select_need(
            snapshot.model_copy(update={"needs": {need: 60}}),
            need,
            [shop],
            settings,
            Decimal(0),
            {},
        )
        is None
    )


def test_planner_ojol_shift_done_waits_until_midnight_wib(state, settings):
    from app.modules.worker.planner import next_step

    shift_done_state = state.model_copy(
        update={
            "phase": "idle",
            "ojol_shift_done": True,
            "buttons": ["Berhenti jadi mitra ojol"],
        }
    )
    step = next_step(shift_done_state, settings)
    assert step.action == "wait"
    assert "8 jam" in step.reason
    assert "00.00 WIB" in step.reason
    assert step.wait_seconds > 0


def test_parse_snapshot_detects_shift_done_from_text():
    from app.modules.worker.planner import parse_snapshot

    raw = {
        "text": "Mitra ojol bisa narik paling lama 8 jam per hari, lanjut besok mulai jam 00.00.",
        "wallet": "35 koin",
        "tiles": {"Bensin": "72%", "Kondisi": "97%", "Kuota HP": "46%"},
        "buttons": [{"text": "Berhenti jadi mitra ojol", "disabled": False}],
    }
    snapshot = parse_snapshot(raw)
    assert snapshot.ojol_shift_done is True


def test_planner_ojol_maintenance_waits_and_skips_vehicle_maintain(state, settings):
    from app.modules.worker.planner import next_step

    # Low fuel would normally trigger maintain, but ojol_maintenance suppresses it
    maint_state = state.model_copy(
        update={
            "phase": "idle",
            "fuel": 10,
            "condition": 20,
            "ojol_maintenance": True,
            "buttons": ["Berhenti jadi mitra ojol"],
        }
    )
    step = next_step(maint_state, settings)
    assert step.action == "wait"
    assert "Fitur Auto Ojol sedang maintenance" in step.reason
    assert step.wait_seconds == settings.idle_poll_seconds


def test_select_shop_prefers_cheapest_regardless_of_akademis_and_randomizes_ties(
    state, settings, shop_preview, monkeypatch
):
    akademis = shop_preview([product("Isi pulsa", "0.7", "data", 40)]).model_copy(
        update={"id": "aka-1", "name": "Akademis.ai Konter", "distance_squared": 0}
    )
    murah_a = shop_preview([product("Isi pulsa", "0.5", "data", 40)]).model_copy(
        update={"id": "toko-a", "name": "Konter A", "distance_squared": 900}
    )
    murah_b = shop_preview([product("Isi pulsa", "0.5", "data", 40)]).model_copy(
        update={"id": "toko-b", "name": "Konter B", "distance_squared": 1600}
    )
    monkeypatch.setattr("app.modules.worker.planner.random.choice", lambda seq: seq[0])
    sel_a, _ = select_shop(state, "data", [akademis, murah_a, murah_b], settings, Decimal(0))
    monkeypatch.setattr("app.modules.worker.planner.random.choice", lambda seq: seq[-1])
    sel_b, _ = select_shop(state, "data", [akademis, murah_a, murah_b], settings, Decimal(0))
    assert sel_a is not None and sel_b is not None
    assert {sel_a[0].id, sel_b[0].id} == {"toko-a", "toko-b"}


def test_parse_snapshot_detects_ojol_maintenance_from_text():
    from app.modules.worker.planner import parse_snapshot

    raw = {
        "text": "Layanan Ojol sedang dalam perbaikan dan pemeliharaan sistem (maintenance).",
        "wallet": "35 koin",
        "tiles": {"Bensin": "72%", "Kondisi": "97%", "Kuota HP": "46%"},
        "buttons": [{"text": "Berhenti jadi mitra ojol", "disabled": False}],
    }
    snapshot = parse_snapshot(raw)
    assert snapshot.ojol_maintenance is True


def test_select_shop_prefers_cheapest_and_randomizes_equal_price_ties(
    state, settings, shop_preview, monkeypatch
):
    from app.core.models import ShopPreview

    cheap_a = ShopPreview(
        id="shop-a",
        plot_id="A01-U01",
        name="Konter A",
        category="konter-pulsa",
        distance_squared=900,
        products=[product("Isi pulsa", "0.5", "data", 40)],
    )
    cheap_b = ShopPreview(
        id="shop-b",
        plot_id="B02-U02",
        name="Konter B",
        category="konter-pulsa",
        distance_squared=1,
        products=[product("Isi pulsa", "0.5", "data", 40)],
    )
    expensive_akademis = ShopPreview(
        id="shop-ak",
        plot_id="C03-U03",
        name="Akademis.ai Konter",
        category="konter-pulsa",
        distance_squared=0,
        products=[product("Isi pulsa", "0.9", "data", 40)],
    )
    shops = [expensive_akademis, cheap_a, cheap_b]
    monkeypatch.setattr("app.modules.worker.planner.random.choice", lambda seq: seq[0])
    pick_first, _ = select_shop(state, "data", shops, settings, Decimal(0))
    monkeypatch.setattr("app.modules.worker.planner.random.choice", lambda seq: seq[-1])
    pick_last, _ = select_shop(state, "data", shops, settings, Decimal(0))
    assert pick_first is not None and pick_last is not None
    assert {pick_first[0].id, pick_last[0].id} == {"shop-a", "shop-b"}

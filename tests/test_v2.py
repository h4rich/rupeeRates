from __future__ import annotations

import asyncio
from pathlib import Path
import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.services.cache import CacheService
from app.services.currency_service import CurrencyService


def make_v2_mock_transport(call_counts: dict[str, int], *, fail_primary: bool = False, fail_all: bool = False):
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        key = f"{request.url.host}{request.url.path}"
        call_counts[key] = call_counts.get(key, 0) + 1

        if fail_all:
            raise httpx.ConnectError("All providers down", request=request)

        if "open.er-api.com" in url:
            if fail_primary:
                raise httpx.ConnectError("Primary down", request=request)
            base = request.url.path.rsplit("/", 1)[-1].upper()
            rates_by_base = {
                "USD": {"USD": 1.0, "INR": 92.5, "EUR": 0.92, "GBP": 0.79, "AED": 3.6725, "JPY": 154.2},
                "INR": {"INR": 1.0, "USD": 0.01081, "EUR": 0.00995, "GBP": 0.00854, "AED": 0.0397, "JPY": 1.667},
            }
            return httpx.Response(
                200,
                json={
                    "result": "success",
                    "base_code": base,
                    "time_last_update_unix": 1766361751,
                    "time_last_update_utc": "Tue, 22 Dec 2026 00:02:31 +0000",
                    "rates": rates_by_base.get(base, rates_by_base["USD"]),
                },
            )

        if "frankfurter" in url:
            if request.url.path.endswith("/currencies"):
                return httpx.Response(
                    200,
                    json={"INR": "Indian Rupee", "USD": "US Dollar", "EUR": "Euro", "GBP": "British Pound", "JPY": "Japanese Yen"},
                )
            if request.url.path.endswith("/latest"):
                return httpx.Response(
                    200,
                    json={"base": "INR", "date": "2026-12-22", "rates": {"USD": 0.0108, "EUR": 0.0099, "GBP": 0.0085}},
                )
            if ".." in request.url.path:
                symbols = request.url.params.get("symbols")
                if symbols:
                    return httpx.Response(
                        200,
                        json={
                            "base": "INR",
                            "start_date": "2026-11-22",
                            "end_date": "2026-12-22",
                            "rates": {
                                "2026-11-22": {symbols: 0.0105},
                                "2026-12-07": {symbols: 0.0107},
                                "2026-12-22": {symbols: 0.01081},
                            },
                        },
                    )
                return httpx.Response(
                    200,
                    json={
                        "base": "INR",
                        "rates": {
                            "2026-12-21": {"USD": 0.0107, "EUR": 0.0098},
                            "2026-12-22": {"USD": 0.01081, "EUR": 0.00995},
                        },
                    },
                )

        return httpx.Response(404, json={"message": "Not found"})

    return httpx.MockTransport(handler)


def build_v2_client(tmp_path: Path, *, fail_primary: bool = False, fail_all: bool = False):
    counts: dict[str, int] = {}
    db_file = tmp_path / "v2.db"
    settings = Settings(database_url=f"sqlite:///{db_file.as_posix()}", db_path=db_file)
    cache = CacheService(redis_url="", default_ttl_seconds=600)
    service = CurrencyService(
        cache=cache,
        max_retries=0,
        transport=make_v2_mock_transport(counts, fail_primary=fail_primary, fail_all=fail_all),
    )
    app = create_app(settings=settings, frankfurter_service=service)
    return TestClient(app), counts, service


def test_matrix_cache_and_provider_fallback(tmp_path: Path) -> None:
    client, counts, _ = build_v2_client(tmp_path)

    r1 = client.get("/api/rates/matrix", params={"base": "INR"})
    assert r1.status_code == 200
    assert r1.json()["data"]["provider"] == "ExchangeRate-API"
    assert r1.json()["data"]["cached"] is False
    assert "AED" in r1.json()["data"]["rates"]

    r2 = client.get("/api/rates/matrix", params={"base": "INR"})
    assert r2.status_code == 200
    assert r2.json()["data"]["cached"] is True
    assert counts["open.er-api.com/v6/latest/INR"] == 1

    # Fallback to Frankfurter when primary fails
    fb_client, _, _ = build_v2_client(tmp_path / "fb", fail_primary=True)
    fb_res = fb_client.get("/api/rates/matrix", params={"base": "INR"})
    assert fb_res.status_code == 200
    assert fb_res.json()["data"]["provider"] == "Frankfurter (ECB)"


def test_rates_table_compare_and_csv_export(tmp_path: Path) -> None:
    client, _, _ = build_v2_client(tmp_path)

    tbl = client.get("/api/rates/table", params={"base": "INR", "search": "eur", "page": 1, "limit": 10})
    assert tbl.status_code == 200
    rows = tbl.json()["data"]["rates"]
    assert len(rows) == 1
    assert rows[0]["code"] == "EUR"

    csv_res = client.get("/api/rates/export.csv", params={"base": "INR"})
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]
    assert "Base,Code,Currency Name" in csv_res.text

    cmp_res = client.get("/api/rates/compare", params={"base": "INR", "targets": "USD,EUR,GBP", "days": 30})
    assert cmp_res.status_code == 200
    assert len(cmp_res.json()["data"]["items"]) == 3


def test_auth_preferences_alerts_and_user_isolation(tmp_path: Path) -> None:
    client, _, _ = build_v2_client(tmp_path)

    reg = client.post(
        "/api/auth/register",
        json={"email": "alex@example.com", "full_name": "Alex Rao", "password": "strongpassword123"},
    )
    assert reg.status_code == 201
    token = reg.json()["data"]["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["data"]["email"] == "alex@example.com"

    pref = client.put("/api/preferences", json={"base_currency": "USD", "theme": "dark"}, headers=headers)
    assert pref.status_code == 200
    assert pref.json()["data"]["base_currency"] == "USD"

    alert = client.post(
        "/api/alerts",
        json={"from": "INR", "to": "USD", "target_rate": 0.0105, "direction": "above", "note": "Transfer"},
        headers=headers,
    )
    assert alert.status_code == 201
    assert alert.json()["data"]["reached"] is True
    alert_id = alert.json()["data"]["id"]

    # Anonymous cannot see user's alerts
    anon_alerts = client.get("/api/alerts")
    assert anon_alerts.json()["data"]["count"] == 0

    del_res = client.delete(f"/api/alerts/{alert_id}", headers=headers)
    assert del_res.status_code == 200


def test_all_providers_down_returns_503(tmp_path: Path) -> None:
    client, _, _ = build_v2_client(tmp_path, fail_all=True)
    res = client.get("/api/rates/matrix", params={"base": "INR"})
    assert res.status_code == 503
    assert res.json()["success"] is False


def test_inflight_deduplication(tmp_path: Path) -> None:
    _, counts, service = build_v2_client(tmp_path)

    async def run():
        results = await asyncio.gather(
            service.get_rates_matrix("INR"),
            service.get_rates_matrix("INR"),
            service.get_rates_matrix("INR"),
        )
        return results

    res = asyncio.run(run())
    assert len(res) == 3
    assert counts["open.er-api.com/v6/latest/INR"] == 1

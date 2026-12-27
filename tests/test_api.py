from __future__ import annotations

import json
from pathlib import Path
import httpx
from fastapi.testclient import TestClient

from app.cache import MemoryCache
from app.config import Settings
from app.db.repositories import Repository
from app.db.session import SQLDatabaseManager
from app.main import create_app
from app.services.frankfurter import FrankfurterService
from app.services.gemini_advisor import GeminiFXService


def make_mock_transport(call_counts: dict[str, int], *, fail_mode: bool = False) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        call_counts[path] = call_counts.get(path, 0) + 1

        if fail_mode:
            raise httpx.ConnectError("Simulated Frankfurter outage", request=request)

        if path.endswith("/currencies"):
            return httpx.Response(
                200,
                json={
                    "INR": "Indian Rupee",
                    "USD": "United States Dollar",
                    "EUR": "Euro",
                    "GBP": "British Pound",
                },
            )

        if path.endswith("/latest"):
            base = request.url.params.get("base", "EUR")
            symbols = request.url.params.get("symbols", "USD")
            rate_table = {
                ("INR", "USD"): 0.010756,
                ("USD", "INR"): 92.9714,
                ("INR", "EUR"): 0.009912,
                ("INR", "GBP"): 0.008451,
            }
            rate = rate_table.get((base, symbols), 1.25)
            return httpx.Response(
                200,
                json={
                    "amount": 1.0,
                    "base": base,
                    "date": "2026-12-03",
                    "rates": {symbols: rate},
                },
            )

        if ".." in path:
            symbols = request.url.params.get("symbols", "USD")
            return httpx.Response(
                200,
                json={
                    "amount": 1.0,
                    "base": request.url.params.get("base", "INR"),
                    "start_date": "2026-11-03",
                    "end_date": "2026-12-03",
                    "rates": {
                        "2026-11-03": {symbols: 0.01055},
                        "2026-11-18": {symbols: 0.01070},
                        "2026-12-03": {symbols: 0.01076},
                    },
                },
            )

        return httpx.Response(404, json={"message": "not found"})

    return httpx.MockTransport(handler)


def build_test_client(
    tmp_path: Path,
    *,
    ttl_seconds: int = 600,
    fail_mode: bool = False,
    gemini_api_key: str = "",
    generate_fn=None,
):
    call_counts: dict[str, int] = {}
    db_path = tmp_path / "test_rupeerates.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    settings = Settings(
        database_url=db_url,
        db_path=db_path,
        cache_ttl_seconds=ttl_seconds,
        gemini_api_key=gemini_api_key,
    )
    db_mgr = SQLDatabaseManager(db_url)
    db_mgr.init_db()
    db = Repository(db_mgr, history_limit=settings.history_limit)
    service = FrankfurterService(
        base_url="https://api.frankfurter.dev/v1",
        cache=MemoryCache(default_ttl_seconds=ttl_seconds),
        transport=make_mock_transport(call_counts, fail_mode=fail_mode),
    )
    ai_service = GeminiFXService(
        api_key=gemini_api_key,
        model="gemini-3.5-flash-lite",
        frankfurter=service,
        db=db,
        cache=service.cache,
        generate_fn=generate_fn,
    )
    app = create_app(settings=settings, frankfurter_service=service, ai_service=ai_service)
    return TestClient(app), call_counts, service


def test_currencies_and_caching(tmp_path: Path) -> None:
    client, calls, _ = build_test_client(tmp_path)

    res1 = client.get("/api/currencies")
    assert res1.status_code == 200
    body1 = res1.json()
    assert body1["success"] is True
    assert body1["data"]["count"] == 4
    assert body1["data"]["cached"] is False

    res2 = client.get("/api/currencies")
    assert res2.status_code == 200
    assert res2.json()["data"]["cached"] is True
    assert calls["/v1/currencies"] == 1


def test_convert_and_10min_rate_cache(tmp_path: Path) -> None:
    client, calls, _ = build_test_client(tmp_path)

    res1 = client.get("/api/convert", params={"from": "INR", "to": "USD", "amount": 1000})
    assert res1.status_code == 200
    data1 = res1.json()["data"]
    assert data1["from"] == "INR"
    assert data1["to"] == "USD"
    assert data1["amount"] == 1000.0
    assert data1["rate"] == 0.010756
    assert data1["converted_amount"] == 10.756
    assert data1["cached"] is False
    assert calls["/v1/latest"] == 1

    # Second call for same pair within 10 minutes must come from memory, not the API
    res2 = client.get("/api/convert", params={"from": "INR", "to": "USD", "amount": 2500})
    assert res2.status_code == 200
    data2 = res2.json()["data"]
    assert data2["converted_amount"] == 26.89
    assert data2["cached"] is True
    assert calls["/v1/latest"] == 1


def test_conversion_history_keeps_last_20(tmp_path: Path) -> None:
    client, _, _ = build_test_client(tmp_path)

    for i in range(1, 26):
        res = client.get("/api/convert", params={"from": "INR", "to": "USD", "amount": i * 10})
        assert res.status_code == 200

    hist_res = client.get("/api/history")
    assert hist_res.status_code == 200
    history = hist_res.json()["data"]["history"]
    assert len(history) == 20
    # Newest first: 250 down to 60
    assert history[0]["amount"] == 250.0
    assert history[-1]["amount"] == 60.0

    clear_res = client.delete("/api/history")
    assert clear_res.status_code == 200
    assert clear_res.json()["data"]["deleted_count"] == 20


def test_favourites_sqlite_crud(tmp_path: Path) -> None:
    client, _, _ = build_test_client(tmp_path)

    create_res = client.post("/api/favourites", json={"from": "inr", "to": "usd"})
    assert create_res.status_code == 201
    created = create_res.json()["data"]
    assert created["from"] == "INR"
    assert created["to"] == "USD"
    assert created["rate"] == 0.010756
    pair_id = created["id"]

    # Duplicate rejected cleanly with 409
    dup_res = client.post("/api/favourites", json={"from": "INR", "to": "USD"})
    assert dup_res.status_code == 409
    assert dup_res.json()["success"] is False
    assert dup_res.json()["error"]["code"] == "PAIR_ALREADY_EXISTS"

    # List returns saved pair with live/cached rate
    list_res = client.get("/api/favourites")
    assert list_res.status_code == 200
    favs = list_res.json()["data"]["favourites"]
    assert len(favs) == 1
    assert favs[0]["id"] == pair_id

    # Delete works and subsequent delete returns friendly 404
    del_res = client.delete(f"/api/favourites/{pair_id}")
    assert del_res.status_code == 200
    assert del_res.json()["data"]["deleted_id"] == pair_id

    missing_res = client.delete(f"/api/favourites/{pair_id}")
    assert missing_res.status_code == 404
    assert missing_res.json()["error"]["code"] == "FAVOURITE_NOT_FOUND"


def test_rate_history_30_days(tmp_path: Path) -> None:
    client, _, _ = build_test_client(tmp_path)

    res = client.get("/api/rates/history", params={"from": "INR", "to": "USD", "days": 30})
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["from"] == "INR"
    assert data["to"] == "USD"
    assert len(data["series"]) == 3
    assert data["stats"]["min"] == 0.01055
    assert data["stats"]["max"] == 0.01076


def test_friendly_errors_for_bad_inputs_and_api_down(tmp_path: Path) -> None:
    client, _, _ = build_test_client(tmp_path)

    # Unknown currency
    res_unknown = client.get("/api/convert", params={"from": "INR", "to": "XYZ", "amount": 100})
    assert res_unknown.status_code == 400
    assert res_unknown.json()["success"] is False
    assert res_unknown.json()["error"]["code"] == "UNKNOWN_CURRENCY"

    # Zero amount
    res_zero = client.get("/api/convert", params={"from": "INR", "to": "USD", "amount": 0})
    assert res_zero.status_code == 400
    assert res_zero.json()["error"]["code"] == "NON_POSITIVE_AMOUNT"

    # Negative amount
    res_neg = client.get("/api/convert", params={"from": "INR", "to": "USD", "amount": -50})
    assert res_neg.status_code == 400
    assert res_neg.json()["error"]["code"] == "NON_POSITIVE_AMOUNT"

    # Non-numeric amount
    res_nan = client.get("/api/convert", params={"from": "INR", "to": "USD", "amount": "abc"})
    assert res_nan.status_code == 400
    assert res_nan.json()["error"]["code"] == "INVALID_AMOUNT"

    # Upstream API down returns friendly 503 and never crashes
    down_client, _, _ = build_test_client(tmp_path / "down", fail_mode=True)
    res_down = down_client.get("/api/currencies")
    assert res_down.status_code == 503
    assert res_down.json()["success"] is False
    assert res_down.json()["error"]["code"] == "UPSTREAM_API_UNAVAILABLE"


def test_openapi_docs_include_all_json_endpoints(tmp_path: Path) -> None:
    client, _, _ = build_test_client(tmp_path)

    docs_res = client.get("/docs")
    assert docs_res.status_code == 200

    spec_res = client.get("/openapi.json")
    assert spec_res.status_code == 200
    paths = spec_res.json()["paths"]

    expected_paths = {
        "/api/health",
        "/api/currencies",
        "/api/convert",
        "/api/rates/latest",
        "/api/rates/history",
        "/api/favourites",
        "/api/favourites/{pair_id}",
        "/api/history",
        "/api/ai/insights",
        "/api/ai/ask",
        "/api/ai/calculate",
    }
    assert expected_paths.issubset(set(paths.keys()))


def test_ai_rate_insight_and_10min_cache(tmp_path: Path) -> None:
    ai_calls = {"count": 0}

    async def fake_generate(_system: str, _prompt: str, _schema) -> str:
        ai_calls["count"] += 1
        return json.dumps(
            {
                "headline": "INR/USD is at the top of its 30-day range",
                "timing_signal": "FAVORABLE",
                "volatility_label": "LOW",
                "summary": "The latest rate of 0.010756 sits at the 100th percentile of the 30-day window.",
                "key_drivers": [
                    "Latest rate sits above the 30-day average.",
                    "Daily volatility remains low across the window.",
                ],
                "action_tip": "Converting 1,000 INR now locks in the strongest 30-day level.",
            }
        )

    client, _, _ = build_test_client(tmp_path, generate_fn=fake_generate)

    res1 = client.get("/api/ai/insights", params={"from": "INR", "to": "USD", "amount": 1000, "days": 30})
    assert res1.status_code == 200
    data1 = res1.json()["data"]
    assert data1["timing_signal"] == "FAVORABLE"
    assert data1["volatility_label"] == "LOW"
    assert data1["metrics"]["percentile_in_range"] == 100.0
    assert data1["metrics"]["recent_momentum"] == "UP"
    assert data1["impact"]["at_30d_low"] == 10.55
    assert data1["impact"]["diff_vs_low"] == 0.206
    assert data1["cached"] is False
    assert ai_calls["count"] == 1

    # Second identical call within 10 minutes must come from memory cache
    res2 = client.get("/api/ai/insights", params={"from": "INR", "to": "USD", "amount": 1000, "days": 30})
    assert res2.status_code == 200
    assert res2.json()["data"]["cached"] is True
    assert ai_calls["count"] == 1


def test_ai_ask_copilot_grounded_in_live_rates_and_sqlite(tmp_path: Path) -> None:
    ai_calls = {"count": 0}

    async def fake_generate(_system: str, prompt: str, schema) -> str:
        ai_calls["count"] += 1
        if schema.__name__ == "_IntentAIOutput":
            return json.dumps(
                {
                    "intent": "convert",
                    "from_currency": "INR",
                    "to_currencies": ["EUR", "GBP"],
                    "amount": 25000,
                    "days": 30,
                }
            )
        assert "247.8" in prompt
        assert "211.275" in prompt
        return json.dumps(
            {
                "answer": "25,000 INR equals 247.80 EUR (at 0.009912) and 211.275 GBP (at 0.008451) today."
            }
        )

    client, _, _ = build_test_client(tmp_path, generate_fn=fake_generate)
    client.post("/api/favourites", json={"from": "INR", "to": "USD"})

    res1 = client.post(
        "/api/ai/ask",
        json={"question": "Convert 25000 INR to EUR and GBP"},
    )
    assert res1.status_code == 200
    data1 = res1.json()["data"]
    assert data1["intent"] == "convert"
    assert len(data1["conversions"]) == 2
    assert "SQLite Favourite Pairs" in data1["grounded_sources"]
    assert data1["cached"] is False
    assert ai_calls["count"] == 2

    # Same question again served from 10-min cache
    res2 = client.post(
        "/api/ai/ask",
        json={"question": "Convert 25000 INR to EUR and GBP"},
    )
    assert res2.status_code == 200
    assert res2.json()["data"]["cached"] is True
    assert ai_calls["count"] == 2


def test_ai_missing_key_returns_friendly_503(tmp_path: Path) -> None:
    client, _, _ = build_test_client(tmp_path, gemini_api_key="")

    health = client.get("/api/health").json()["data"]
    assert health["ai"]["configured"] is False

    res_insight = client.get("/api/ai/insights", params={"from": "INR", "to": "USD", "amount": 1000})
    assert res_insight.status_code == 503
    assert res_insight.json()["success"] is False
    assert res_insight.json()["error"]["code"] == "AI_NOT_CONFIGURED"

    res_ask = client.post("/api/ai/ask", json={"question": "How much is 100 INR in USD?"})
    assert res_ask.status_code == 503
    assert res_ask.json()["error"]["code"] == "AI_NOT_CONFIGURED"


def test_ai_candidate_models_fallback_order(tmp_path: Path) -> None:
    _, _, service = build_test_client(tmp_path)
    fb_mgr = SQLDatabaseManager(f"sqlite:///{(tmp_path / 'fallback.db').as_posix()}")
    fb_mgr.init_db()
    advisor = GeminiFXService(
        api_key="dummy-key",
        model="gemini-2.5-flash",
        frankfurter=service,
        db=Repository(fb_mgr),
    )
    candidates = advisor._candidate_models()
    assert candidates[0] == "gemini-2.5-flash"
    assert "gemini-3.5-flash-lite" in candidates
    assert "gemini-3.5-flash" in candidates


def test_ai_multi_currency_calculator_and_cache(tmp_path: Path) -> None:
    ai_calls = {"count": 0}

    async def fake_generate(_system: str, _prompt: str, _schema) -> str:
        ai_calls["count"] += 1
        return json.dumps(
            {
                "target_currency": "USD",
                "items": [
                    {"label": "India Team", "amount": 1000, "currency": "INR"},
                    {"label": "UK Contractor", "amount": 200, "currency": "GBP"},
                ],
            }
        )

    client, _, _ = build_test_client(tmp_path, generate_fn=fake_generate)

    res1 = client.post(
        "/api/ai/calculate",
        json={"text": "1000 INR India Team + 200 GBP UK Contractor", "target_currency": "USD"},
    )
    assert res1.status_code == 200
    data1 = res1.json()["data"]
    assert data1["target_currency"] == "USD"
    assert len(data1["items"]) == 2
    assert data1["total_converted"] == round(10.756 + 250.0, 4)
    assert data1["cached"] is False
    assert ai_calls["count"] == 1

    res2 = client.post(
        "/api/ai/calculate",
        json={"text": "1000 INR India Team + 200 GBP UK Contractor", "target_currency": "USD"},
    )
    assert res2.status_code == 200
    assert res2.json()["data"]["cached"] is True
    assert ai_calls["count"] == 1

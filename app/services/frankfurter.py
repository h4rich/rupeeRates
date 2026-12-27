from __future__ import annotations

from datetime import datetime, timedelta, timezone
import math
import re
from typing import Any

import httpx

from app.cache import MemoryCache
from app.exceptions import AppError

CURRENCY_CODE_RE = re.compile(r"^[A-Z]{3}$")


def _compute_stats(series: list[dict[str, Any]]) -> dict[str, float | None]:
    if not series:
        return {
            "min": None,
            "max": None,
            "average": None,
            "latest": None,
            "change": None,
            "change_percent": None,
        }

    values = [point["rate"] for point in series]
    first = values[0]
    latest = values[-1]
    change = round(latest - first, 6)
    change_percent = round(((latest - first) / first) * 100, 2) if first != 0 else 0.0
    return {
        "min": min(values),
        "max": max(values),
        "average": round(sum(values) / len(values), 6),
        "latest": latest,
        "change": change,
        "change_percent": change_percent,
    }


class FrankfurterService:
    """Async Frankfurter API client with a 10-minute in-memory TTL cache."""

    def __init__(
        self,
        *,
        base_url: str = "https://api.frankfurter.dev/v1",
        cache: MemoryCache | None = None,
        timeout_seconds: float = 8.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.cache = cache or MemoryCache(default_ttl_seconds=600)
        self.timeout_seconds = timeout_seconds
        self.transport = transport

    async def _fetch_json(self, path: str, params: dict[str, Any] | None = None) -> Any:
        try:
            async with httpx.AsyncClient(
                base_url=self.base_url,
                timeout=self.timeout_seconds,
                transport=self.transport,
                headers={"Accept": "application/json"},
            ) as client:
                response = await client.get(path, params=params)
        except httpx.TimeoutException as exc:
            raise AppError(
                "The Frankfurter exchange rate service timed out. Please try again in a moment.",
                status_code=503,
                code="UPSTREAM_API_TIMEOUT",
            ) from exc
        except httpx.HTTPError as exc:
            raise AppError(
                "The Frankfurter exchange rate service is currently unreachable. Please try again shortly.",
                status_code=503,
                code="UPSTREAM_API_UNAVAILABLE",
            ) from exc

        if response.status_code >= 400:
            upstream_message = ""
            try:
                err_body = response.json()
                if isinstance(err_body, dict):
                    upstream_message = str(err_body.get("message", ""))
            except ValueError:
                pass

            if response.status_code in (404, 422):
                raise AppError(
                    upstream_message
                    or "Requested currency or date range was not recognized by the rate provider.",
                    status_code=400,
                    code="INVALID_RATE_REQUEST",
                )

            raise AppError(
                "The exchange rate provider returned an unexpected error. Please try again shortly.",
                status_code=503,
                code="UPSTREAM_API_UNAVAILABLE",
                details={"upstream_status": response.status_code},
            )

        try:
            return response.json()
        except ValueError as exc:
            raise AppError(
                "Received an invalid JSON response from the exchange rate provider.",
                status_code=503,
                code="UPSTREAM_API_INVALID_RESPONSE",
            ) from exc

    async def get_currencies(self) -> dict[str, Any]:
        cache_key = "currencies"
        hit = self.cache.get(cache_key)
        if hit is not None:
            return {
                **hit.value,
                "cached": True,
                "cache_expires_at": hit.expires_at_iso,
            }

        raw = await self._fetch_json("/currencies")
        if not isinstance(raw, dict) or not raw:
            raise AppError(
                "Received an invalid currency list from the exchange rate provider.",
                status_code=503,
                code="UPSTREAM_API_INVALID_RESPONSE",
            )

        currencies = sorted(
            [{"code": str(code).upper(), "name": str(name)} for code, name in raw.items()],
            key=lambda item: item["code"],
        )
        currency_map = {item["code"]: item["name"] for item in currencies}
        payload = {
            "currencies": currencies,
            "currency_map": currency_map,
            "count": len(currencies),
        }
        expires_at_iso = self.cache.set(cache_key, payload)

        return {
            **payload,
            "cached": False,
            "cache_expires_at": expires_at_iso,
        }

    async def validate_currency(self, code: str | None, field_name: str = "currency") -> str:
        if code is None or not str(code).strip():
            raise AppError(
                f"Missing {field_name} currency code. Please provide a 3-letter code such as INR or USD.",
                status_code=400,
                code="MISSING_CURRENCY",
            )

        normalized = str(code).strip().upper()
        if not CURRENCY_CODE_RE.match(normalized):
            raise AppError(
                f'Invalid {field_name} currency "{code}". Currency codes must be 3 letters (e.g. INR, USD).',
                status_code=400,
                code="INVALID_CURRENCY_FORMAT",
            )

        currencies_data = await self.get_currencies()
        if normalized not in currencies_data["currency_map"]:
            raise AppError(
                f'Unknown {field_name} currency "{normalized}". Check /api/currencies for all supported codes.',
                status_code=400,
                code="UNKNOWN_CURRENCY",
            )
        return normalized

    async def get_latest_rate(self, raw_from: str | None, raw_to: str | None) -> dict[str, Any]:
        from_curr = await self.validate_currency(raw_from, "source")
        to_curr = await self.validate_currency(raw_to, "target")

        today_str = datetime.now(timezone.utc).date().isoformat()
        if from_curr == to_curr:
            return {
                "from": from_curr,
                "to": to_curr,
                "rate": 1.0,
                "date": today_str,
                "cached": False,
                "cache_expires_at": None,
            }

        cache_key = f"rate:{from_curr}:{to_curr}"
        hit = self.cache.get(cache_key)
        if hit is not None:
            return {
                "from": from_curr,
                "to": to_curr,
                "rate": hit.value["rate"],
                "date": hit.value["date"],
                "cached": True,
                "cache_expires_at": hit.expires_at_iso,
            }

        data = await self._fetch_json(
            "/latest", params={"base": from_curr, "symbols": to_curr}
        )
        rate = data.get("rates", {}).get(to_curr) if isinstance(data, dict) else None
        if not isinstance(rate, (int, float)) or not math.isfinite(rate) or rate <= 0:
            raise AppError(
                f"Exchange rate for {from_curr} to {to_curr} is currently unavailable.",
                status_code=503,
                code="RATE_UNAVAILABLE",
            )

        entry = {
            "rate": float(rate),
            "date": str(data.get("date") or today_str),
        }
        expires_at_iso = self.cache.set(cache_key, entry)

        return {
            "from": from_curr,
            "to": to_curr,
            "rate": entry["rate"],
            "date": entry["date"],
            "cached": False,
            "cache_expires_at": expires_at_iso,
        }

    async def convert(
        self, raw_from: str | None, raw_to: str | None, raw_amount: Any
    ) -> dict[str, Any]:
        if raw_amount is None or str(raw_amount).strip() == "":
            raise AppError("Please enter an amount to convert.", status_code=400, code="MISSING_AMOUNT")

        try:
            numeric_amount = float(raw_amount)
        except (TypeError, ValueError) as exc:
            raise AppError(
                f'Invalid amount "{raw_amount}". Please enter a valid positive number.',
                status_code=400,
                code="INVALID_AMOUNT",
            ) from exc

        if not math.isfinite(numeric_amount):
            raise AppError(
                "Amount must be a finite positive number.",
                status_code=400,
                code="INVALID_AMOUNT",
            )

        if numeric_amount <= 0:
            raise AppError(
                "Amount must be greater than zero. Zero or negative values cannot be converted.",
                status_code=400,
                code="NON_POSITIVE_AMOUNT",
            )

        rate_info = await self.get_latest_rate(raw_from, raw_to)
        converted_amount = round(numeric_amount * rate_info["rate"], 6)

        return {
            "from": rate_info["from"],
            "to": rate_info["to"],
            "amount": numeric_amount,
            "rate": rate_info["rate"],
            "converted_amount": converted_amount,
            "date": rate_info["date"],
            "cached": rate_info["cached"],
            "cache_expires_at": rate_info["cache_expires_at"],
        }

    async def get_history(
        self,
        raw_from: str | None,
        raw_to: str | None,
        days: int | None = 30,
        range_key: str | None = None,
    ) -> dict[str, Any]:
        from_curr = await self.validate_currency(raw_from, "source")
        to_curr = await self.validate_currency(raw_to, "target")
        if days is None:
            days = 30

        if not isinstance(days, int) or days < 1 or days > 365:
            raise AppError(
                "Days parameter must be a whole number between 1 and 365.",
                status_code=400,
                code="INVALID_DAYS",
            )

        end_date = datetime.now(timezone.utc).date()
        start_date = end_date - timedelta(days=days)
        start_str = start_date.isoformat()
        end_str = end_date.isoformat()

        if from_curr == to_curr:
            series = [
                {"date": start_str, "rate": 1.0},
                {"date": end_str, "rate": 1.0},
            ]
            return {
                "from": from_curr,
                "to": to_curr,
                "days": days,
                "start_date": start_str,
                "end_date": end_str,
                "series": series,
                "stats": _compute_stats(series),
                "cached": False,
                "cache_expires_at": None,
            }

        cache_key = f"history:{from_curr}:{to_curr}:{days}:{end_str}"
        hit = self.cache.get(cache_key)
        if hit is not None:
            return {
                **hit.value,
                "cached": True,
                "cache_expires_at": hit.expires_at_iso,
            }

        data = await self._fetch_json(
            f"/{start_str}..{end_str}",
            params={"base": from_curr, "symbols": to_curr},
        )
        raw_rates = data.get("rates", {}) if isinstance(data, dict) else {}
        series = []
        for date_key in sorted(raw_rates.keys()):
            val = raw_rates[date_key].get(to_curr) if isinstance(raw_rates[date_key], dict) else None
            if isinstance(val, (int, float)) and math.isfinite(val):
                series.append({"date": date_key, "rate": float(val)})

        payload = {
            "from": from_curr,
            "to": to_curr,
            "days": days,
            "start_date": str(data.get("start_date") or start_str),
            "end_date": str(data.get("end_date") or end_str),
            "series": series,
            "stats": _compute_stats(series),
        }
        expires_at_iso = self.cache.set(cache_key, payload)

        return {
            **payload,
            "cached": False,
            "cache_expires_at": expires_at_iso,
        }

    def get_cache_stats(self) -> dict[str, int]:
        return self.cache.stats()

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import math
import re
import time
from typing import Any, Awaitable, Callable

import httpx

from app.exceptions import AppError
from app.services.cache import CacheService

CURRENCY_CODE_RE = re.compile(r"^[A-Z]{3}$")

# Range mapping for historical charts (days back from today)
RANGE_TO_DAYS: dict[str, int] = {
    "1D": 1,
    "7D": 7,
    "1M": 30,
    "3M": 90,
    "6M": 180,
    "1Y": 365,
    "5Y": 1825,
}

# Supplementary display names for currencies beyond ECB/Frankfurter's 30 codes
EXTRA_CURRENCY_NAMES: dict[str, str] = {
    "AED": "UAE Dirham",
    "AFN": "Afghan Afghani",
    "ALL": "Albanian Lek",
    "AMD": "Armenian Dram",
    "ANG": "Netherlands Antillean Guilder",
    "AOA": "Angolan Kwanza",
    "ARS": "Argentine Peso",
    "AWG": "Aruban Florin",
    "AZN": "Azerbaijani Manat",
    "BAM": "Bosnia-Herzegovina Convertible Mark",
    "BBD": "Barbadian Dollar",
    "BDT": "Bangladeshi Taka",
    "BGN": "Bulgarian Lev",
    "BHD": "Bahraini Dinar",
    "BIF": "Burundian Franc",
    "BMD": "Bermudian Dollar",
    "BND": "Brunei Dollar",
    "BOB": "Bolivian Boliviano",
    "BSD": "Bahamian Dollar",
    "BTN": "Bhutanese Ngultrum",
    "BWP": "Botswanan Pula",
    "BYN": "Belarusian Ruble",
    "BZD": "Belize Dollar",
    "CLP": "Chilean Peso",
    "COP": "Colombian Peso",
    "CRC": "Costa Rican Colón",
    "CUP": "Cuban Peso",
    "CVE": "Cape Verdean Escudo",
    "DOP": "Dominican Peso",
    "DZD": "Algerian Dinar",
    "EGP": "Egyptian Pound",
    "ETB": "Ethiopian Birr",
    "FJD": "Fijian Dollar",
    "GEL": "Georgian Lari",
    "GHS": "Ghanaian Cedi",
    "GMD": "Gambian Dalasi",
    "GTQ": "Guatemalan Quetzal",
    "HNL": "Honduran Lempira",
    "HRK": "Croatian Kuna",
    "HTG": "Haitian Gourde",
    "IQD": "Iraqi Dinar",
    "IRR": "Iranian Rial",
    "JMD": "Jamaican Dollar",
    "JOD": "Jordanian Dinar",
    "KES": "Kenyan Shilling",
    "KGS": "Kyrgystani Som",
    "KHR": "Cambodian Riel",
    "KWD": "Kuwaiti Dinar",
    "KZT": "Kazakhstani Tenge",
    "LAK": "Laotian Kip",
    "LBP": "Lebanese Pound",
    "LKR": "Sri Lankan Rupee",
    "MAD": "Moroccan Dirham",
    "MDL": "Moldovan Leu",
    "MGA": "Malagasy Ariary",
    "MKD": "Macedonian Denar",
    "MMK": "Myanma Kyat",
    "MNT": "Mongolian Tugrik",
    "MOP": "Macanese Pataca",
    "MUR": "Mauritian Rupee",
    "MVR": "Maldivian Rufiyaa",
    "MWK": "Malawian Kwacha",
    "MZN": "Mozambican Metical",
    "NAD": "Namibian Dollar",
    "NGN": "Nigerian Naira",
    "NIO": "Nicaraguan Córdoba",
    "NPR": "Nepalese Rupee",
    "OMR": "Omani Rial",
    "PAB": "Panamanian Balboa",
    "PEN": "Peruvian Sol",
    "PGK": "Papua New Guinean Kina",
    "PKR": "Pakistani Rupee",
    "PYG": "Paraguayan Guarani",
    "QAR": "Qatari Rial",
    "RSD": "Serbian Dinar",
    "RUB": "Russian Ruble",
    "RWF": "Rwandan Franc",
    "SAR": "Saudi Riyal",
    "SCR": "Seychellois Rupee",
    "SDG": "Sudanese Pound",
    "SLL": "Sierra Leonean Leone",
    "SOS": "Somali Shilling",
    "SRD": "Surinamese Dollar",
    "SZL": "Swazi Lilangeni",
    "TJS": "Tajikistani Somoni",
    "TND": "Tunisian Dinar",
    "TOP": "Tongan Paʻanga",
    "TTD": "Trinidad and Tobago Dollar",
    "TWD": "New Taiwan Dollar",
    "TZS": "Tanzanian Shilling",
    "UAH": "Ukrainian Hryvnia",
    "UGX": "Ugandan Shilling",
    "UYU": "Uruguayan Peso",
    "UZS": "Uzbekistan Som",
    "VES": "Venezuelan Bolívar",
    "VND": "Vietnamese Dong",
    "VUV": "Vanuatu Vatu",
    "WST": "Samoan Tala",
    "XAF": "CFA Franc BEAC",
    "XCD": "East Caribbean Dollar",
    "XOF": "CFA Franc BCEAO",
    "XPF": "CFP Franc",
    "YER": "Yemeni Rial",
    "ZMW": "Zambian Kwacha",
    "ZWL": "Zimbabwean Dollar",
}


def compute_stats(series: list[dict[str, Any]]) -> dict[str, float | None]:
    if not series:
        return {
            "min": None,
            "max": None,
            "average": None,
            "latest": None,
            "change": None,
            "change_percent": None,
        }
    values = [float(p["rate"]) for p in series]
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


def _downsample(series: list[dict[str, Any]], max_points: int = 240) -> list[dict[str, Any]]:
    if len(series) <= max_points:
        return series
    step = (len(series) - 1) / (max_points - 1)
    indices = sorted({round(i * step) for i in range(max_points)})
    return [series[i] for i in indices]


class CurrencyService:
    """High-performance multi-provider FX service with connection pooling,
    in-flight request deduplication, exponential backoff, and two-tier caching.
    """

    def __init__(
        self,
        *,
        exchangerate_base_url: str = "https://open.er-api.com/v6",
        frankfurter_base_url: str = "https://api.frankfurter.dev/v1",
        cache: CacheService | None = None,
        timeout_seconds: float = 8.0,
        max_retries: int = 2,
        rates_ttl_seconds: int = 600,
        currencies_ttl_seconds: int = 21600,
        history_ttl_seconds: int = 1800,
        transport: httpx.AsyncBaseTransport | None = None,
        log_callback: Callable[[str, str, int | None, float, bool, str | None], None] | None = None,
    ) -> None:
        self.exchangerate_base_url = exchangerate_base_url.rstrip("/")
        self.frankfurter_base_url = frankfurter_base_url.rstrip("/")
        self.cache = cache or CacheService(default_ttl_seconds=rates_ttl_seconds)
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.rates_ttl_seconds = rates_ttl_seconds
        self.currencies_ttl_seconds = currencies_ttl_seconds
        self.history_ttl_seconds = history_ttl_seconds
        self._transport = transport
        self._log_callback = log_callback
        self._client: httpx.AsyncClient | None = None
        self._client_loop: asyncio.AbstractEventLoop | None = None
        self._inflight: dict[str, asyncio.Task[Any]] = {}

    def _get_client(self) -> httpx.AsyncClient:
        loop = asyncio.get_running_loop()
        if (
            self._client is None
            or self._client.is_closed
            or self._client_loop is not loop
            or (self._client_loop is not None and self._client_loop.is_closed())
        ):
            limits = httpx.Limits(max_connections=50, max_keepalive_connections=20)
            self._client = httpx.AsyncClient(
                timeout=self.timeout_seconds,
                limits=limits,
                transport=self._transport,
                headers={"Accept": "application/json", "User-Agent": "RupeeRates/2.0"},
            )
            self._client_loop = loop
        return self._client

    async def close(self) -> None:
        if self._client is not None and not self._client.is_closed:
            await self._client.aclose()
            self._client = None

    async def _deduplicated(self, key: str, coro_factory: Callable[[], Awaitable[Any]]) -> Any:
        existing = self._inflight.get(key)
        if existing is not None and existing.get_loop() is asyncio.get_running_loop() and not existing.done():
            return await existing
        task = asyncio.create_task(coro_factory())
        self._inflight[key] = task
        try:
            return await task
        finally:
            if self._inflight.get(key) is task:
                self._inflight.pop(key, None)

    def _record_log(
        self,
        provider: str,
        endpoint: str,
        status_code: int | None,
        latency_ms: float,
        cache_hit: bool,
        error_message: str | None = None,
    ) -> None:
        if self._log_callback is not None:
            try:
                self._log_callback(provider, endpoint, status_code, latency_ms, cache_hit, error_message)
            except Exception:
                pass

    async def _fetch_json_with_retry(
        self,
        provider: str,
        url: str,
        params: dict[str, Any] | None = None,
    ) -> Any:
        client = self._get_client()
        last_error: Exception | None = None
        last_status: int | None = None

        for attempt in range(self.max_retries + 1):
            start = time.perf_counter()
            try:
                resp = await client.get(url, params=params)
                latency_ms = round((time.perf_counter() - start) * 1000, 2)
                last_status = resp.status_code

                if resp.status_code in (429, 500, 502, 503, 504) and attempt < self.max_retries:
                    await asyncio.sleep(0.35 * (2 ** attempt))
                    continue

                if resp.status_code >= 400:
                    msg = f"HTTP {resp.status_code}"
                    try:
                        body = resp.json()
                        if isinstance(body, dict) and body.get("message"):
                            msg = str(body["message"])
                    except ValueError:
                        pass
                    self._record_log(provider, url, resp.status_code, latency_ms, False, msg)
                    if resp.status_code in (404, 422):
                        raise AppError(msg, status_code=400, code="INVALID_RATE_REQUEST")
                    if resp.status_code == 429:
                        raise AppError(
                            "Exchange rate provider rate limit reached. Please try again shortly.",
                            status_code=503,
                            code="UPSTREAM_RATE_LIMITED",
                        )
                    raise AppError(
                        "Exchange rate provider returned an error. Please try again shortly.",
                        status_code=503,
                        code="UPSTREAM_API_UNAVAILABLE",
                        details={"provider": provider, "status": resp.status_code},
                    )

                data = resp.json()
                self._record_log(provider, url, resp.status_code, latency_ms, False, None)
                return data
            except AppError:
                raise
            except (httpx.TimeoutException, httpx.HTTPError, ValueError) as exc:
                latency_ms = round((time.perf_counter() - start) * 1000, 2)
                last_error = exc
                self._record_log(provider, url, last_status, latency_ms, False, str(exc)[:240])
                if attempt < self.max_retries:
                    await asyncio.sleep(0.35 * (2 ** attempt))
                    continue

        if isinstance(last_error, httpx.TimeoutException):
            raise AppError(
                "Exchange rate provider timed out. Please try again shortly.",
                status_code=503,
                code="UPSTREAM_API_TIMEOUT",
            ) from last_error
        raise AppError(
            "Exchange rate providers are currently unreachable. Please try again shortly.",
            status_code=503,
            code="UPSTREAM_API_UNAVAILABLE",
        ) from last_error

    async def get_rates_matrix(self, raw_base: str = "USD") -> dict[str, Any]:
        """Fetch & cache all 160+ rates for a base currency in one HTTP request.
        Uses open.er-api.com as primary provider and Frankfurter as fallback.
        """
        base = str(raw_base or "USD").strip().upper()
        if not CURRENCY_CODE_RE.match(base):
            raise AppError(
                f'Invalid base currency "{raw_base}". Use a 3-letter ISO code such as INR or USD.',
                status_code=400,
                code="INVALID_CURRENCY_FORMAT",
            )

        cache_key = f"matrix:{base}"
        cached_val, expires_iso = await self.cache.get_json(cache_key)
        if cached_val is not None:
            return {
                **cached_val,
                "cached": True,
                "cache_expires_at": expires_iso,
            }

        async def _load() -> dict[str, Any]:
            # Primary: ExchangeRate-API open endpoint (166 currencies, no key)
            try:
                raw = await self._fetch_json_with_retry(
                    "exchangerate-api", f"{self.exchangerate_base_url}/latest/{base}"
                )
                rates_obj = raw.get("rates") if isinstance(raw, dict) else None
                if isinstance(raw, dict) and raw.get("result") == "success" and isinstance(rates_obj, dict):
                    clean_rates = {
                        str(k).upper(): float(v)
                        for k, v in rates_obj.items()
                        if CURRENCY_CODE_RE.match(str(k).upper())
                        and isinstance(v, (int, float))
                        and math.isfinite(v)
                        and v > 0
                    }
                    clean_rates[base] = 1.0
                    updated_utc = str(raw.get("time_last_update_utc") or datetime.now(timezone.utc).isoformat())
                    date_str = str(
                        datetime.fromtimestamp(raw["time_last_update_unix"], tz=timezone.utc).date().isoformat()
                        if isinstance(raw.get("time_last_update_unix"), (int, float))
                        else datetime.now(timezone.utc).date().isoformat()
                    )
                    payload = {
                        "base": base,
                        "rates": clean_rates,
                        "date": date_str,
                        "updated_at": updated_utc,
                        "provider": "ExchangeRate-API",
                        "count": len(clean_rates),
                    }
                    exp = await self.cache.set_json(cache_key, payload, ttl_seconds=self.rates_ttl_seconds)
                    return {**payload, "cached": False, "cache_expires_at": exp}
            except AppError:
                pass

            # Fallback: Frankfurter API (30 ECB currencies)
            raw_ff = await self._fetch_json_with_retry(
                "frankfurter", f"{self.frankfurter_base_url}/latest", params={"base": base}
            )
            ff_rates = raw_ff.get("rates") if isinstance(raw_ff, dict) else None
            if not isinstance(ff_rates, dict):
                raise AppError(
                    "Received an invalid rate response from all exchange rate providers.",
                    status_code=503,
                    code="UPSTREAM_API_INVALID_RESPONSE",
                )
            clean_rates = {
                str(k).upper(): float(v)
                for k, v in ff_rates.items()
                if isinstance(v, (int, float)) and math.isfinite(v) and v > 0
            }
            clean_rates[base] = 1.0
            date_str = str(raw_ff.get("date") or datetime.now(timezone.utc).date().isoformat())
            payload = {
                "base": base,
                "rates": clean_rates,
                "date": date_str,
                "updated_at": f"{date_str} UTC",
                "provider": "Frankfurter (ECB)",
                "count": len(clean_rates),
            }
            exp = await self.cache.set_json(cache_key, payload, ttl_seconds=self.rates_ttl_seconds)
            return {**payload, "cached": False, "cache_expires_at": exp}

        return await self._deduplicated(cache_key, _load)

    async def get_currencies(self) -> dict[str, Any]:
        """Return 160+ supported currencies with display names & historical-chart availability flag."""
        cache_key = "currencies:all"
        cached_val, expires_iso = await self.cache.get_json(cache_key)
        if cached_val is not None:
            return {
                **cached_val,
                "cached": True,
                "cache_expires_at": expires_iso,
            }

        async def _load() -> dict[str, Any]:
            # Load ECB names + historical support set from Frankfurter
            ff_names: dict[str, str] = {}
            try:
                raw_ff = await self._fetch_json_with_retry(
                    "frankfurter", f"{self.frankfurter_base_url}/currencies"
                )
                if isinstance(raw_ff, dict):
                    ff_names = {str(k).upper(): str(v) for k, v in raw_ff.items()}
            except AppError:
                pass

            # Load full 166-currency universe from primary rate matrix
            matrix_codes: set[str] = set()
            provider_name = "Frankfurter (ECB)"
            try:
                matrix = await self.get_rates_matrix("USD")
                matrix_codes = set(matrix["rates"].keys())
                provider_name = matrix["provider"]
            except AppError:
                if not ff_names:
                    raise

            all_codes = sorted(matrix_codes | set(ff_names.keys()))
            name_map: dict[str, str] = {}
            currencies: list[dict[str, Any]] = []
            for code in all_codes:
                display_name = ff_names.get(code) or EXTRA_CURRENCY_NAMES.get(code) or code
                name_map[code] = display_name
                currencies.append(
                    {
                        "code": code,
                        "name": display_name,
                        "has_history": code in ff_names,
                    }
                )

            payload = {
                "currencies": currencies,
                "currency_map": name_map,
                "history_codes": sorted(ff_names.keys()),
                "count": len(currencies),
                "provider": provider_name,
            }
            exp = await self.cache.set_json(cache_key, payload, ttl_seconds=self.currencies_ttl_seconds)
            return {**payload, "cached": False, "cache_expires_at": exp}

        return await self._deduplicated(cache_key, _load)

    async def validate_currency(self, code: str | None, field_name: str = "currency") -> str:
        if code is None or not str(code).strip():
            raise AppError(
                f"Missing {field_name} currency code. Provide a 3-letter code such as INR or USD.",
                status_code=400,
                code="MISSING_CURRENCY",
            )
        normalized = str(code).strip().upper()
        if not CURRENCY_CODE_RE.match(normalized):
            raise AppError(
                f'Invalid {field_name} currency "{code}". Currency codes must be 3 letters.',
                status_code=400,
                code="INVALID_CURRENCY_FORMAT",
            )
        currencies_data = await self.get_currencies()
        if normalized not in currencies_data["currency_map"]:
            raise AppError(
                f'Unknown {field_name} currency "{normalized}". Check /api/currencies for supported codes.',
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
                "updated_at": f"{today_str} UTC",
                "provider": "Identity",
                "cached": False,
                "cache_expires_at": None,
            }

        matrix = await self.get_rates_matrix(from_curr)
        rate = matrix["rates"].get(to_curr)
        if rate is None:
            raise AppError(
                f"Exchange rate for {from_curr} to {to_curr} is currently unavailable.",
                status_code=503,
                code="RATE_UNAVAILABLE",
            )

        return {
            "from": from_curr,
            "to": to_curr,
            "rate": float(rate),
            "date": matrix["date"],
            "updated_at": matrix["updated_at"],
            "provider": matrix["provider"],
            "cached": matrix["cached"],
            "cache_expires_at": matrix["cache_expires_at"],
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
            raise AppError("Amount must be a finite positive number.", status_code=400, code="INVALID_AMOUNT")
        if numeric_amount <= 0:
            raise AppError(
                "Amount must be greater than zero. Zero or negative values cannot be converted.",
                status_code=400,
                code="NON_POSITIVE_AMOUNT",
            )

        rate_info = await self.get_latest_rate(raw_from, raw_to)
        return {
            "from": rate_info["from"],
            "to": rate_info["to"],
            "amount": numeric_amount,
            "rate": rate_info["rate"],
            "converted_amount": round(numeric_amount * rate_info["rate"], 6),
            "date": rate_info["date"],
            "updated_at": rate_info["updated_at"],
            "provider": rate_info["provider"],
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

        resolved_days = days if days is not None else 30
        if range_key:
            rk = range_key.strip().upper()
            if rk not in RANGE_TO_DAYS:
                raise AppError(
                    f'Invalid range "{range_key}". Use one of: {", ".join(RANGE_TO_DAYS.keys())}.',
                    status_code=400,
                    code="INVALID_RANGE",
                )
            resolved_days = RANGE_TO_DAYS[rk]
        if not isinstance(resolved_days, int) or resolved_days < 1 or resolved_days > 1825:
            raise AppError("Days parameter must be between 1 and 1825.", status_code=400, code="INVALID_DAYS")

        end_date = datetime.now(timezone.utc).date()
        # Ensure at least a 5-day fetch window for 1D so weekends/holidays still yield real ECB observations
        fetch_days = max(resolved_days, 5)
        start_date = end_date - timedelta(days=fetch_days)
        start_str = start_date.isoformat()
        end_str = end_date.isoformat()

        if from_curr == to_curr:
            series = [{"date": start_str, "rate": 1.0}, {"date": end_str, "rate": 1.0}]
            return {
                "from": from_curr,
                "to": to_curr,
                "days": resolved_days,
                "range": range_key.upper() if range_key else f"{resolved_days}D",
                "start_date": start_str,
                "end_date": end_str,
                "provider": "Identity",
                "series": series,
                "stats": compute_stats(series),
                "cached": False,
                "cache_expires_at": None,
            }

        cache_key = f"history:{from_curr}:{to_curr}:{resolved_days}:{end_str}"
        cached_val, expires_iso = await self.cache.get_json(cache_key)
        if cached_val is not None:
            return {
                **cached_val,
                "cached": True,
                "cache_expires_at": expires_iso,
            }

        async def _load() -> dict[str, Any]:
            try:
                data = await self._fetch_json_with_retry(
                    "frankfurter",
                    f"{self.frankfurter_base_url}/{start_str}..{end_str}",
                    params={"base": from_curr, "symbols": to_curr},
                )
            except AppError as exc:
                if exc.code == "INVALID_RATE_REQUEST":
                    raise AppError(
                        f"Historical ECB time-series data is not available for {from_curr}/{to_curr}. "
                        "Live conversion rates are still supported for all 160+ currencies.",
                        status_code=400,
                        code="HISTORY_UNAVAILABLE_FOR_PAIR",
                    ) from exc
                raise

            raw_rates = data.get("rates", {}) if isinstance(data, dict) else {}
            full_series = []
            for date_key in sorted(raw_rates.keys()):
                val = raw_rates[date_key].get(to_curr) if isinstance(raw_rates[date_key], dict) else None
                if isinstance(val, (int, float)) and math.isfinite(val):
                    full_series.append({"date": date_key, "rate": float(val)})

            if resolved_days == 1 and len(full_series) >= 2:
                full_series = full_series[-2:]

            series = _downsample(full_series, max_points=240)
            payload = {
                "from": from_curr,
                "to": to_curr,
                "days": resolved_days,
                "range": range_key.upper() if range_key else f"{resolved_days}D",
                "start_date": full_series[0]["date"] if full_series else str(data.get("start_date") or start_str),
                "end_date": full_series[-1]["date"] if full_series else str(data.get("end_date") or end_str),
                "provider": "Frankfurter (ECB)",
                "series": series,
                "stats": compute_stats(full_series),
            }
            exp = await self.cache.set_json(cache_key, payload, ttl_seconds=self.history_ttl_seconds)
            return {**payload, "cached": False, "cache_expires_at": exp}

        return await self._deduplicated(cache_key, _load)

    async def get_rates_table(
        self,
        raw_base: str = "INR",
        search: str = "",
        sort_by: str = "code",
        order: str = "asc",
        page: int = 1,
        limit: int = 25,
    ) -> dict[str, Any]:
        """Return paginated, searchable, sortable live exchange rate table with optional 24h delta."""
        base = await self.validate_currency(raw_base, "base")
        matrix, currencies_data = await asyncio.gather(
            self.get_rates_matrix(base),
            self.get_currencies(),
        )
        name_map = currencies_data["currency_map"]
        history_codes = set(currencies_data.get("history_codes", []))

        # Optionally enrich ECB currencies with 1-period change in a single Frankfurter call
        changes: dict[str, float] = {}
        if base in history_codes:
            end_d = datetime.now(timezone.utc).date()
            start_d = end_d - timedelta(days=5)
            change_key = f"changes:{base}:{end_d.isoformat()}"
            cached_changes, _ = await self.cache.get_json(change_key)
            if isinstance(cached_changes, dict):
                changes = cached_changes
            else:
                try:
                    raw = await self._fetch_json_with_retry(
                        "frankfurter",
                        f"{self.frankfurter_base_url}/{start_d.isoformat()}..{end_d.isoformat()}",
                        params={"base": base},
                    )
                    rates_by_date = raw.get("rates", {}) if isinstance(raw, dict) else {}
                    sorted_dates = sorted(rates_by_date.keys())
                    if len(sorted_dates) >= 2:
                        prev_rates = rates_by_date[sorted_dates[-2]]
                        curr_rates = rates_by_date[sorted_dates[-1]]
                        for code, curr_val in curr_rates.items():
                            prev_val = prev_rates.get(code)
                            if (
                                isinstance(curr_val, (int, float))
                                and isinstance(prev_val, (int, float))
                                and prev_val > 0
                            ):
                                changes[code.upper()] = round(((curr_val - prev_val) / prev_val) * 100, 2)
                    await self.cache.set_json(change_key, changes, ttl_seconds=self.history_ttl_seconds)
                except AppError:
                    pass

        q = search.strip().lower()
        rows: list[dict[str, Any]] = []
        for code, rate in matrix["rates"].items():
            if code == base:
                continue
            name = name_map.get(code, code)
            if q and q not in code.lower() and q not in name.lower():
                continue
            rows.append(
                {
                    "code": code,
                    "name": name,
                    "rate": rate,
                    "inverse_rate": round(1.0 / rate, 6) if rate > 0 else None,
                    "change_percent": changes.get(code),
                    "has_history": code in history_codes and base in history_codes,
                }
            )

        reverse = order.lower() == "desc"
        if sort_by == "name":
            rows.sort(key=lambda r: r["name"].lower(), reverse=reverse)
        elif sort_by == "rate":
            rows.sort(key=lambda r: r["rate"], reverse=reverse)
        elif sort_by == "change":
            rows.sort(key=lambda r: (r["change_percent"] is None, r["change_percent"] or 0.0), reverse=reverse)
        else:
            rows.sort(key=lambda r: r["code"], reverse=reverse)

        total = len(rows)
        page = max(1, page)
        limit = max(1, min(200, limit))
        start_idx = (page - 1) * limit
        paged_rows = rows[start_idx : start_idx + limit]

        return {
            "base": base,
            "date": matrix["date"],
            "updated_at": matrix["updated_at"],
            "provider": matrix["provider"],
            "cached": matrix["cached"],
            "page": page,
            "limit": limit,
            "total": total,
            "total_pages": max(1, math.ceil(total / limit)),
            "rates": paged_rows,
        }

    async def compare_currencies(
        self, raw_base: str, raw_targets: list[str], days: int = 30
    ) -> dict[str, Any]:
        """Compare 2-5 currencies against a base currency with live rates & normalized history."""
        base = await self.validate_currency(raw_base, "base")
        targets: list[str] = []
        for t in raw_targets:
            code = await self.validate_currency(t, "target")
            if code != base and code not in targets:
                targets.append(code)
        if len(targets) < 1 or len(targets) > 5:
            raise AppError(
                "Please select between 1 and 5 target currencies different from the base currency.",
                status_code=400,
                code="INVALID_COMPARE_TARGETS",
            )

        matrix = await self.get_rates_matrix(base)
        currencies_data = await self.get_currencies()
        name_map = currencies_data["currency_map"]

        async def _hist(target: str) -> dict[str, Any]:
            try:
                h = await self.get_history(base, target, days=days)
                series = h["series"]
                first = series[0]["rate"] if series else None
                normalized = [
                    {
                        "date": pt["date"],
                        "rate": pt["rate"],
                        "indexed": round((pt["rate"] / first) * 100, 3) if first else 100.0,
                    }
                    for pt in series
                ]
                return {
                    "code": target,
                    "name": name_map.get(target, target),
                    "rate": matrix["rates"].get(target),
                    "stats": h["stats"],
                    "history_available": True,
                    "series": normalized,
                }
            except AppError:
                return {
                    "code": target,
                    "name": name_map.get(target, target),
                    "rate": matrix["rates"].get(target),
                    "stats": None,
                    "history_available": False,
                    "series": [],
                }

        results = list(await asyncio.gather(*(_hist(t) for t in targets)))
        return {
            "base": base,
            "days": days,
            "date": matrix["date"],
            "updated_at": matrix["updated_at"],
            "provider": matrix["provider"],
            "items": results,
        }

    def get_cache_stats(self) -> dict[str, Any]:
        return self.cache.stats()

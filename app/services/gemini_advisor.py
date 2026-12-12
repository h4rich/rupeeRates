from __future__ import annotations

import asyncio
import json
import math
from typing import Any, Awaitable, Callable, Literal

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from app.cache import MemoryCache
from app.database import Database
from app.exceptions import AppError
from app.services.frankfurter import FrankfurterService

GenerateFn = Callable[[str, str, type[BaseModel] | None], Awaitable[str]]


class _InsightAIOutput(BaseModel):
    headline: str
    timing_signal: Literal["FAVORABLE", "NEUTRAL", "WAIT_OR_SPLIT"]
    volatility_label: Literal["LOW", "MODERATE", "HIGH"]
    summary: str
    key_drivers: list[str] = Field(min_length=1, max_length=4)
    action_tip: str


class _IntentAIOutput(BaseModel):
    intent: Literal["convert", "compare_favourites", "history_summary", "general_fx"]
    from_currency: str | None = None
    to_currencies: list[str] = Field(default_factory=list)
    amount: float | None = None
    days: int = 30


class _AskSynthesisAIOutput(BaseModel):
    answer: str


class _BasketLineItemAIOutput(BaseModel):
    label: str
    amount: float
    currency: str


class _BasketParseAIOutput(BaseModel):
    target_currency: str = "INR"
    items: list[_BasketLineItemAIOutput] = Field(default_factory=list)


def compute_real_money_impact(
    amount: float, latest_converted: float, stats: dict[str, Any]
) -> dict[str, float | None]:
    """Calculate exact target-currency difference vs period low, average, and high."""
    if stats.get("min") is None or stats.get("average") is None or stats.get("max") is None:
        return {
            "at_30d_low": None,
            "at_30d_avg": None,
            "at_30d_high": None,
            "diff_vs_low": None,
            "diff_vs_avg": None,
            "diff_vs_high": None,
        }

    at_low = round(amount * float(stats["min"]), 4)
    at_avg = round(amount * float(stats["average"]), 4)
    at_high = round(amount * float(stats["max"]), 4)
    return {
        "at_30d_low": at_low,
        "at_30d_avg": at_avg,
        "at_30d_high": at_high,
        "diff_vs_low": round(latest_converted - at_low, 4),
        "diff_vs_avg": round(latest_converted - at_avg, 4),
        "diff_vs_high": round(latest_converted - at_high, 4),
    }


def compute_fx_metrics(series: list[dict[str, Any]], stats: dict[str, Any]) -> dict[str, Any]:
    """Compute deterministic FX indicators from 30-day historical rates before prompting Gemini."""
    if not series or stats.get("latest") is None:
        return {
            "percentile_in_range": None,
            "vs_average_percent": None,
            "daily_volatility_percent": None,
            "recent_momentum": "FLAT",
        }

    latest = float(stats["latest"])
    low = float(stats["min"])
    high = float(stats["max"])
    avg = float(stats["average"])

    if high > low:
        percentile = round(((latest - low) / (high - low)) * 100, 1)
    else:
        percentile = 50.0

    vs_avg = round(((latest - avg) / avg) * 100, 2) if avg else 0.0

    returns: list[float] = []
    for idx in range(1, len(series)):
        prev_rate = series[idx - 1]["rate"]
        curr_rate = series[idx]["rate"]
        if prev_rate > 0:
            returns.append(((curr_rate - prev_rate) / prev_rate) * 100)

    if len(returns) >= 2:
        mean_ret = sum(returns) / len(returns)
        variance = sum((r - mean_ret) ** 2 for r in returns) / len(returns)
        volatility = round(math.sqrt(variance), 3)
    else:
        volatility = 0.0

    momentum: Literal["UP", "DOWN", "FLAT"] = "FLAT"
    if len(series) >= 3:
        recent_delta = series[-1]["rate"] - series[-3]["rate"]
        threshold = series[-3]["rate"] * 0.0005
        if recent_delta > threshold:
            momentum = "UP"
        elif recent_delta < -threshold:
            momentum = "DOWN"

    return {
        "percentile_in_range": percentile,
        "vs_average_percent": vs_avg,
        "daily_volatility_percent": volatility,
        "recent_momentum": momentum,
    }


DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
FALLBACK_GEMINI_MODELS = (
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
)


class GeminiFXService:
    """Grounded Gemini AI Copilot and FX Timing Advisor for RupeeRates."""

    def __init__(
        self,
        *,
        api_key: str,
        model: str = DEFAULT_GEMINI_MODEL,
        frankfurter: FrankfurterService,
        db: Database,
        cache: MemoryCache | None = None,
        generate_fn: GenerateFn | None = None,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.model = (model or DEFAULT_GEMINI_MODEL).strip()
        self.frankfurter = frankfurter
        self.db = db
        self.cache = cache or frankfurter.cache
        self._generate_fn = generate_fn
        self._client: genai.Client | None = None

    def _candidate_models(self) -> list[str]:
        candidates = [self.model]
        for fallback in FALLBACK_GEMINI_MODELS:
            if fallback not in candidates:
                candidates.append(fallback)
        return candidates

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key) or self._generate_fn is not None

    def status(self) -> dict[str, Any]:
        return {
            "configured": self.is_configured,
            "model": self.model,
        }

    def _get_client(self) -> genai.Client:
        if not self.api_key:
            raise AppError(
                "Gemini AI is not configured yet. Add GEMINI_API_KEY to your .env file to enable AI Insights and FX Copilot.",
                status_code=503,
                code="AI_NOT_CONFIGURED",
            )
        if self._client is None:
            self._client = genai.Client(api_key=self.api_key)
        return self._client

    async def _call_gemini(
        self,
        *,
        system_instruction: str,
        prompt: str,
        response_schema: type[BaseModel],
    ) -> tuple[BaseModel, str]:
        model_used = self.model
        if self._generate_fn is not None:
            raw_text = await self._generate_fn(system_instruction, prompt, response_schema)
        else:
            client = self._get_client()
            raw_text = ""
            last_exc: Exception | None = None

            for candidate_model in self._candidate_models():
                try:
                    response = await client.aio.models.generate_content(
                        model=candidate_model,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            temperature=0.2,
                            response_mime_type="application/json",
                            response_schema=response_schema,
                        ),
                    )
                    raw_text = response.text or ""
                    model_used = candidate_model
                    last_exc = None
                    break
                except Exception as exc:
                    last_exc = exc
                    msg = str(exc).lower()
                    if "api key" in msg or "401" in msg or "403" in msg or "permission" in msg:
                        raise AppError(
                            "Gemini API authentication failed. Please check that GEMINI_API_KEY is valid.",
                            status_code=503,
                            code="AI_AUTH_ERROR",
                        ) from exc
                    if "429" in msg or "quota" in msg or "resource_exhausted" in msg:
                        raise AppError(
                            "Gemini API rate limit reached. Please wait a moment and try again.",
                            status_code=503,
                            code="AI_RATE_LIMITED",
                        ) from exc
                    # Retry next fallback model when a model is deprecated (404) or temporarily overloaded (503)
                    if "404" in msg or "not_found" in msg or "503" in msg or "unavailable" in msg:
                        continue
                    raise AppError(
                        "Gemini AI service is temporarily unavailable. Please try again shortly.",
                        status_code=503,
                        code="AI_SERVICE_UNAVAILABLE",
                    ) from exc

            if last_exc is not None:
                msg = str(last_exc).lower()
                if "404" in msg or "not_found" in msg:
                    raise AppError(
                        f'Configured Gemini model "{self.model}" is no longer available. Update GEMINI_MODEL in .env to gemini-3.5-flash-lite.',
                        status_code=503,
                        code="AI_MODEL_UNAVAILABLE",
                    ) from last_exc
                raise AppError(
                    "Gemini AI models are experiencing temporary high demand. Please try again in a few seconds.",
                    status_code=503,
                    code="AI_SERVICE_UNAVAILABLE",
                ) from last_exc

        try:
            return response_schema.model_validate_json(raw_text), model_used
        except Exception:
            try:
                parsed = json.loads(raw_text)
                return response_schema.model_validate(parsed), model_used
            except Exception as exc:
                raise AppError(
                    "Gemini AI returned an unexpected response format. Please try again.",
                    status_code=503,
                    code="AI_INVALID_RESPONSE",
                ) from exc

    async def get_rate_insight(
        self, raw_from: str, raw_to: str, raw_amount: Any = 1000, days: int = 30
    ) -> dict[str, Any]:
        conversion = await self.frankfurter.convert(raw_from, raw_to, raw_amount)
        from_curr = conversion["from"]
        to_curr = conversion["to"]
        amount = conversion["amount"]

        if not self.is_configured:
            # Trigger clear 503 before wasting cache key
            self._get_client()

        cache_key = f"ai_insight:{from_curr}:{to_curr}:{days}:{round(amount, 2)}"
        hit = self.cache.get(cache_key)
        if hit is not None:
            return {
                **hit.value,
                "cached": True,
                "cache_expires_at": hit.expires_at_iso,
            }

        history = await self.frankfurter.get_history(from_curr, to_curr, days)
        stats = history["stats"]
        metrics = compute_fx_metrics(history["series"], stats)
        impact = compute_real_money_impact(amount, conversion["converted_amount"], stats)

        system_instruction = (
            "You are a concise currency analyst for everyday remitters and travelers. "
            "Use ONLY the verified JSON numbers. Never invent exchange rates or dates. "
            "Write short, direct, plain-English sentences referencing the exact converted difference vs the 30-day average/range. "
            "Avoid vague buzzwords. "
            "For timing_signal: use FAVORABLE when above the 60th percentile or positive vs average, "
            "WAIT_OR_SPLIT when below the 30th percentile, and NEUTRAL otherwise. "
            "For volatility_label: LOW if daily_volatility_percent < 0.25, MODERATE if <= 0.60, HIGH if > 0.60."
        )

        context = {
            "pair": f"{from_curr}/{to_curr}",
            "amount_to_convert": amount,
            "converted_amount": conversion["converted_amount"],
            "latest_rate": conversion["rate"],
            "rate_date": conversion["date"],
            "window_days": days,
            "stats": stats,
            "computed_metrics": metrics,
            "real_money_impact": impact,
        }

        ai_result, model_used = await self._call_gemini(
            system_instruction=system_instruction,
            prompt=f"Generate concise, practical FX timing notes from this verified data:\n{json.dumps(context, indent=2)}",
            response_schema=_InsightAIOutput,
        )

        payload = {
            "from": from_curr,
            "to": to_curr,
            "amount": amount,
            "days": days,
            "latest_rate": conversion["rate"],
            "converted_amount": conversion["converted_amount"],
            "metrics": metrics,
            "impact": impact,
            "headline": ai_result.headline,
            "timing_signal": ai_result.timing_signal,
            "volatility_label": ai_result.volatility_label,
            "summary": ai_result.summary,
            "key_drivers": ai_result.key_drivers,
            "action_tip": ai_result.action_tip,
            "disclaimer": "Based on ECB historical reference rates via Frankfurter; check your provider's transfer fee/spread.",
            "model": model_used,
        }
        expires_at_iso = self.cache.set(cache_key, payload)

        return {
            **payload,
            "cached": False,
            "cache_expires_at": expires_at_iso,
        }

    async def ask_copilot(self, raw_question: str) -> dict[str, Any]:
        question = (raw_question or "").strip()
        if len(question) < 2:
            raise AppError(
                "Please enter a question or conversion request for the AI Copilot.",
                status_code=400,
                code="EMPTY_QUESTION",
            )

        if not self.is_configured:
            self._get_client()

        cache_key = f"ai_ask:{question.lower()}"
        hit = self.cache.get(cache_key)
        if hit is not None:
            return {
                **hit.value,
                "cached": True,
                "cache_expires_at": hit.expires_at_iso,
            }

        currencies_data = await self.frankfurter.get_currencies()
        supported_codes = [c["code"] for c in currencies_data["currencies"]]

        # Stage 1: Extract structured intent using Gemini
        intent_prompt = (
            f"User request: {question}\n"
            f"Supported currency codes: {', '.join(supported_codes)}\n"
            "Extract the user's intent:\n"
            "- 'convert' if asking to convert an amount or check rates between currencies\n"
            "- 'compare_favourites' if asking about saved/favourite pairs\n"
            "- 'history_summary' if asking about recent conversions/history\n"
            "- 'general_fx' otherwise.\n"
            "If currencies are mentioned by name (e.g. dollars, euros, rupees, yen, pounds), map them to 3-letter ISO codes. "
            "If an amount is invalid/negative as written, keep that negative/zero number in amount so backend validation catches it."
        )
        intent_out, _ = await self._call_gemini(
            system_instruction="Extract structured FX query parameters as JSON.",
            prompt=intent_prompt,
            response_schema=_IntentAIOutput,
        )

        # Stage 2: Ground with live Frankfurter + SQLite data
        grounded_sources: list[str] = []
        conversions: list[dict[str, Any]] = []
        histories: list[dict[str, Any]] = []

        if intent_out.from_currency and intent_out.to_currencies:
            amt = intent_out.amount if intent_out.amount is not None else 1.0
            days = max(1, min(365, intent_out.days or 30))

            for target_code in intent_out.to_currencies[:5]:
                conv = await self.frankfurter.convert(
                    intent_out.from_currency, target_code, amt
                )
                conversions.append(
                    {
                        "from": conv["from"],
                        "to": conv["to"],
                        "amount": conv["amount"],
                        "rate": conv["rate"],
                        "converted_amount": conv["converted_amount"],
                        "date": conv["date"],
                    }
                )
                hist = await self.frankfurter.get_history(conv["from"], conv["to"], days)
                histories.append(
                    {
                        "pair": f"{conv['from']}/{conv['to']}",
                        "days": days,
                        "stats": hist["stats"],
                        "metrics": compute_fx_metrics(hist["series"], hist["stats"]),
                    }
                )
            grounded_sources.append("Frankfurter Live Rates & 30-Day History")

        favs = self.db.list_favourites()
        fav_enriched: list[dict[str, Any]] = []
        if favs:
            async def _fetch_fav(f: dict[str, Any]) -> dict[str, Any]:
                try:
                    rate_info = await self.frankfurter.get_latest_rate(f["from"], f["to"])
                    hist_info = await self.frankfurter.get_history(f["from"], f["to"], 30)
                    return {
                        "pair": f"{f['from']}/{f['to']}",
                        "rate": rate_info["rate"],
                        "date": rate_info["date"],
                        "change_percent_30d": hist_info["stats"].get("change_percent"),
                    }
                except AppError:
                    return {"pair": f"{f['from']}/{f['to']}", "rate": None}

            fav_enriched = list(await asyncio.gather(*(_fetch_fav(f) for f in favs[:8])))
            grounded_sources.append("SQLite Favourite Pairs")

        recent_history = self.db.list_history()[:10]
        if recent_history:
            grounded_sources.append("SQLite Conversion History (Last 20)")

        if not grounded_sources:
            grounded_sources.append("Frankfurter Supported Currencies")

        # Stage 3: Synthesize grounded natural-language answer
        synthesis_context = {
            "user_question": question,
            "extracted_intent": intent_out.model_dump(),
            "live_conversions": conversions,
            "pair_histories": histories,
            "saved_favourites": fav_enriched,
            "recent_conversion_history": recent_history,
        }

        synthesis, model_used = await self._call_gemini(
            system_instruction=(
                "You are RupeeRates FX Copilot. Answer the user's question clearly and concisely in 2-5 sentences "
                "using ONLY the verified live rates, 30-day statistics, saved favourites, and conversion history "
                "provided in the JSON context. Include exact numbers from the context. Never invent rates."
            ),
            prompt=f"Context:\n{json.dumps(synthesis_context, indent=2)}",
            response_schema=_AskSynthesisAIOutput,
        )

        payload = {
            "question": question,
            "intent": intent_out.intent,
            "answer": synthesis.answer,
            "conversions": conversions,
            "grounded_sources": grounded_sources,
            "model": model_used,
        }
        expires_at_iso = self.cache.set(cache_key, payload)

        return {
            **payload,
            "cached": False,
            "cache_expires_at": expires_at_iso,
        }

    async def calculate_basket(
        self, raw_text: str, raw_target_currency: str | None = None
    ) -> dict[str, Any]:
        text = (raw_text or "").strip()
        if len(text) < 3:
            raise AppError(
                "Please enter expenses, an invoice, or trip items with amounts and currencies.",
                status_code=400,
                code="EMPTY_CALCULATOR_INPUT",
            )

        if not self.is_configured:
            self._get_client()

        target_override = (
            await self.frankfurter.validate_currency(raw_target_currency, "target")
            if raw_target_currency and raw_target_currency.strip()
            else None
        )

        cache_key = f"ai_calc:{target_override or 'AUTO'}:{text.lower()}"
        hit = self.cache.get(cache_key)
        if hit is not None:
            return {
                **hit.value,
                "cached": True,
                "cache_expires_at": hit.expires_at_iso,
            }

        currencies_data = await self.frankfurter.get_currencies()
        supported_codes = [c["code"] for c in currencies_data["currencies"]]

        parse_prompt = (
            f"Input text: {text}\n"
            f"Supported 3-letter ISO currency codes: {', '.join(supported_codes)}\n"
            "Extract every expense/amount line item with:\n"
            "- label: short 1-4 word description (e.g. 'Hotel', 'Design invoice', 'Item 1')\n"
            "- amount: numeric amount\n"
            "- currency: 3-letter ISO code (map symbols like $=USD, €=EUR, £=GBP, ¥=JPY, ₹=INR)\n"
            "Also extract target_currency (3-letter ISO code requested for the total, defaulting to INR if unspecified)."
        )
        parsed, model_used = await self._call_gemini(
            system_instruction="Parse unstructured multi-currency expenses or invoices into clean JSON line items.",
            prompt=parse_prompt,
            response_schema=_BasketParseAIOutput,
        )

        if not parsed.items:
            raise AppError(
                "Could not find any currency amounts in that text. Try e.g. '2400 USD design + 650 EUR hosting'.",
                status_code=400,
                code="NO_ITEMS_EXTRACTED",
            )

        target_currency = target_override or await self.frankfurter.validate_currency(
            parsed.target_currency or "INR", "target"
        )

        converted_items: list[dict[str, Any]] = []
        for item in parsed.items[:15]:
            conv = await self.frankfurter.convert(item.currency, target_currency, item.amount)
            converted_items.append(
                {
                    "label": item.label.strip() or f"{conv['from']} Item",
                    "amount": conv["amount"],
                    "from": conv["from"],
                    "to": conv["to"],
                    "rate": conv["rate"],
                    "converted_amount": conv["converted_amount"],
                    "date": conv["date"],
                }
            )

        total_converted = round(sum(i["converted_amount"] for i in converted_items), 4)
        distinct_sources = sorted({i["from"] for i in converted_items})
        summary = (
            f"Converted {len(converted_items)} item(s) across {', '.join(distinct_sources)} "
            f"into {total_converted:,.2f} {target_currency} at live ECB reference rates."
        )

        payload = {
            "text": text,
            "target_currency": target_currency,
            "items": converted_items,
            "total_converted": total_converted,
            "summary": summary,
            "model": model_used,
        }
        expires_at_iso = self.cache.set(cache_key, payload)

        return {
            **payload,
            "cached": False,
            "cache_expires_at": expires_at_iso,
        }

from __future__ import annotations

from typing import Any, Generic, Literal, TypeVar
from pydantic import BaseModel, ConfigDict, Field

T = TypeVar("T")


class ErrorDetail(BaseModel):
    code: str = Field(..., examples=["UNKNOWN_CURRENCY"])
    message: str = Field(
        ...,
        examples=['Unknown target currency "XYZ". Check /api/currencies for all supported codes.'],
    )
    details: dict[str, Any] | None = None


class ErrorResponse(BaseModel):
    success: bool = False
    error: ErrorDetail


class ApiResponse(BaseModel, Generic[T]):
    success: bool = True
    data: T


class CacheStats(BaseModel):
    entries: int
    hits: int
    misses: int
    ttl_seconds: int


class AIStatusInfo(BaseModel):
    configured: bool
    model: str = Field(..., examples=["gemini-3.5-flash-lite"])


class HealthData(BaseModel):
    status: str = Field(..., examples=["ok"])
    service: str = Field(..., examples=["rupeerates-api"])
    database: str = Field(..., examples=["connected"])
    cache: CacheStats
    ai: AIStatusInfo
    timestamp: str


class CurrencyItem(BaseModel):
    code: str = Field(..., examples=["INR"])
    name: str = Field(..., examples=["Indian Rupee"])


class CurrenciesData(BaseModel):
    currencies: list[CurrencyItem]
    count: int = Field(..., examples=[30])
    cached: bool = False
    cache_expires_at: str | None = None


class LatestRateData(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])
    rate: float = Field(..., examples=[0.010756])
    date: str = Field(..., examples=["2026-12-03"])
    cached: bool = False
    cache_expires_at: str | None = None


class ConversionData(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])
    amount: float = Field(..., examples=[1000.0])
    rate: float = Field(..., examples=[0.010756])
    converted_amount: float = Field(..., examples=[10.756])
    date: str = Field(..., examples=["2026-12-03"])
    cached: bool = False
    cache_expires_at: str | None = None
    history_id: int | None = Field(default=None, examples=[1])


class HistoryPoint(BaseModel):
    date: str = Field(..., examples=["2026-11-03"])
    rate: float = Field(..., examples=[0.010554])


class HistoryStats(BaseModel):
    min: float | None = None
    max: float | None = None
    average: float | None = None
    latest: float | None = None
    change: float | None = None
    change_percent: float | None = None


class RateHistoryData(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])
    days: int = Field(..., examples=[30])
    start_date: str = Field(..., examples=["2026-11-03"])
    end_date: str = Field(..., examples=["2026-12-03"])
    series: list[HistoryPoint]
    stats: HistoryStats
    cached: bool = False
    cache_expires_at: str | None = None


class FavouriteCreateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])


class FavouritePairItem(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: int = Field(..., examples=[1])
    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])
    rate: float | None = Field(default=None, examples=[0.010756])
    date: str | None = Field(default=None, examples=["2026-12-03"])
    cached: bool = False
    cache_expires_at: str | None = None
    created_at: str
    rate_error: str | None = None


class FavouritesListData(BaseModel):
    favourites: list[FavouritePairItem]
    count: int


class FavouriteDeleteData(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    deleted_id: int = Field(..., examples=[1])
    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])


class ConversionHistoryItem(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: int = Field(..., examples=[1])
    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])
    amount: float = Field(..., examples=[1000.0])
    rate: float = Field(..., examples=[0.010756])
    converted_amount: float = Field(..., examples=[10.756])
    rate_date: str = Field(..., examples=["2026-12-03"])
    cached: bool = False
    created_at: str


class ConversionHistoryListData(BaseModel):
    history: list[ConversionHistoryItem]
    count: int


class ClearHistoryData(BaseModel):
    deleted_count: int


class RateMetrics(BaseModel):
    percentile_in_range: float | None = Field(default=None, examples=[68.4])
    vs_average_percent: float | None = Field(default=None, examples=[0.35])
    daily_volatility_percent: float | None = Field(default=None, examples=[0.28])
    recent_momentum: Literal["UP", "DOWN", "FLAT"] = "FLAT"


class RealMoneyImpact(BaseModel):
    at_30d_low: float | None = None
    at_30d_avg: float | None = None
    at_30d_high: float | None = None
    diff_vs_low: float | None = None
    diff_vs_avg: float | None = None
    diff_vs_high: float | None = None


class RateInsightData(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])
    amount: float = Field(..., examples=[1000.0])
    days: int = Field(..., examples=[30])
    latest_rate: float = Field(..., examples=[0.010756])
    converted_amount: float = Field(..., examples=[10.756])
    metrics: RateMetrics
    impact: RealMoneyImpact = Field(default_factory=RealMoneyImpact)
    headline: str
    timing_signal: Literal["FAVORABLE", "NEUTRAL", "WAIT_OR_SPLIT"]
    volatility_label: Literal["LOW", "MODERATE", "HIGH"]
    summary: str
    key_drivers: list[str]
    action_tip: str
    disclaimer: str
    model: str = Field(..., examples=["gemini-3.5-flash-lite"])
    cached: bool = False
    cache_expires_at: str | None = None


class AICalculateRequest(BaseModel):
    text: str = Field(
        ...,
        min_length=3,
        max_length=1000,
        examples=["2400 USD design + 650 EUR hosting + 300 GBP domain"],
    )
    target_currency: str | None = Field(
        default=None,
        description="Optional 3-letter target currency code (e.g. INR). Auto-detected from text if omitted.",
        examples=["INR"],
    )


class AICalculatedItem(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    label: str = Field(..., examples=["Design"])
    amount: float = Field(..., examples=[2400.0])
    from_currency: str = Field(..., alias="from", examples=["USD"])
    to_currency: str = Field(..., alias="to", examples=["INR"])
    rate: float = Field(..., examples=[92.9714])
    converted_amount: float = Field(..., examples=[223131.36])
    date: str = Field(..., examples=["2026-12-03"])


class AICalculateData(BaseModel):
    text: str
    target_currency: str = Field(..., examples=["INR"])
    items: list[AICalculatedItem]
    total_converted: float = Field(..., examples=[320450.12])
    summary: str
    model: str = Field(..., examples=["gemini-3.5-flash-lite"])
    cached: bool = False
    cache_expires_at: str | None = None


class AIAskRequest(BaseModel):
    question: str = Field(
        ...,
        min_length=2,
        max_length=500,
        examples=["Convert 25000 INR to EUR and USD and compare against the 30-day average"],
    )


class AIConversionSnippet(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["EUR"])
    amount: float = Field(..., examples=[25000.0])
    rate: float = Field(..., examples=[0.009912])
    converted_amount: float = Field(..., examples=[247.8])
    date: str = Field(..., examples=["2026-12-03"])


class AIAskData(BaseModel):
    question: str
    intent: str = Field(..., examples=["convert"])
    answer: str
    conversions: list[AIConversionSnippet] = Field(default_factory=list)
    grounded_sources: list[str] = Field(default_factory=list)
    model: str = Field(..., examples=["gemini-3.5-flash-lite"])
    cached: bool = False
    cache_expires_at: str | None = None

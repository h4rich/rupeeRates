from __future__ import annotations

from typing import Any, Generic, TypeVar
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


class HealthData(BaseModel):
    status: str = Field(..., examples=["ok"])
    service: str = Field(..., examples=["rupeerates-api"])
    database: str = Field(..., examples=["connected"])
    cache: CacheStats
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

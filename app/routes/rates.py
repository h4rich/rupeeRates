from __future__ import annotations

from fastapi import APIRouter, Query, Request

from app.schemas import (
    ApiResponse,
    ConversionData,
    CurrenciesData,
    ErrorResponse,
    LatestRateData,
    RateHistoryData,
)

router = APIRouter(tags=["Rates & Conversion"])


@router.get(
    "/api/currencies",
    response_model=ApiResponse[CurrenciesData],
    responses={503: {"model": ErrorResponse, "description": "Frankfurter API unavailable"}},
    summary="List all supported currencies",
    description="Loads all supported currencies from the Frankfurter API and caches the list in memory for 10 minutes.",
)
async def list_currencies(request: Request) -> dict:
    service = request.app.state.frankfurter
    result = await service.get_currencies()
    return {
        "success": True,
        "data": {
            "currencies": result["currencies"],
            "count": result["count"],
            "cached": result["cached"],
            "cache_expires_at": result["cache_expires_at"],
        },
    }


@router.get(
    "/api/convert",
    response_model=ApiResponse[ConversionData],
    responses={
        400: {"model": ErrorResponse, "description": "Invalid/unknown currency or non-positive amount"},
        503: {"model": ErrorResponse, "description": "Frankfurter API unavailable"},
    },
    summary="Convert an amount between two currencies",
    description=(
        "Converts a positive numeric amount at the latest exchange rate (served from memory if "
        "requested again within 10 minutes) and automatically saves the conversion to the last-20 history."
    ),
)
async def convert_currency(
    request: Request,
    from_currency: str = Query(..., alias="from", description="Source 3-letter currency code, e.g. INR"),
    to_currency: str = Query(..., alias="to", description="Target 3-letter currency code, e.g. USD"),
    amount: str = Query(..., description="Positive amount to convert, e.g. 1000"),
    save: bool = Query(True, description="Whether to automatically record this conversion in history"),
) -> dict:
    service = request.app.state.frankfurter
    db = request.app.state.db

    result = await service.convert(from_currency, to_currency, amount)
    history_id = None
    if save:
        history_id = db.record_conversion(
            from_currency=result["from"],
            to_currency=result["to"],
            amount=result["amount"],
            rate=result["rate"],
            converted_amount=result["converted_amount"],
            rate_date=result["date"],
            cached=result["cached"],
        )

    return {
        "success": True,
        "data": {
            **result,
            "history_id": history_id,
        },
    }


@router.get(
    "/api/rates/latest",
    response_model=ApiResponse[LatestRateData],
    responses={
        400: {"model": ErrorResponse, "description": "Invalid or unknown currency"},
        503: {"model": ErrorResponse, "description": "Frankfurter API unavailable"},
    },
    summary="Get latest rate for a currency pair",
    description="Returns the latest exchange rate (cached in memory for 10 minutes) without recording conversion history.",
)
async def get_latest_rate(
    request: Request,
    from_currency: str = Query(..., alias="from", description="Source 3-letter currency code, e.g. INR"),
    to_currency: str = Query(..., alias="to", description="Target 3-letter currency code, e.g. USD"),
) -> dict:
    service = request.app.state.frankfurter
    result = await service.get_latest_rate(from_currency, to_currency)
    return {"success": True, "data": result}


@router.get(
    "/api/rates/history",
    response_model=ApiResponse[RateHistoryData],
    responses={
        400: {"model": ErrorResponse, "description": "Invalid currency or days parameter"},
        503: {"model": ErrorResponse, "description": "Frankfurter API unavailable"},
    },
    summary="Get historical exchange rates (default 30 days)",
    description="Returns daily historical exchange rates and summary statistics over the requested window, cached for 10 minutes.",
)
async def get_rate_history(
    request: Request,
    from_currency: str = Query(..., alias="from", description="Source 3-letter currency code, e.g. INR"),
    to_currency: str = Query(..., alias="to", description="Target 3-letter currency code, e.g. USD"),
    days: int = Query(30, ge=1, le=365, description="Number of past days to fetch (1-365)"),
) -> dict:
    service = request.app.state.frankfurter
    result = await service.get_history(from_currency, to_currency, days)
    return {"success": True, "data": result}

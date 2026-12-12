from __future__ import annotations

from fastapi import APIRouter, Query, Request

from app.schemas import (
    AIAskData,
    AIAskRequest,
    AICalculateData,
    AICalculateRequest,
    ApiResponse,
    ErrorResponse,
    RateInsightData,
)

router = APIRouter(tags=["AI FX Copilot (Gemini)"])


@router.get(
    "/api/ai/insights",
    response_model=ApiResponse[RateInsightData],
    responses={
        400: {"model": ErrorResponse, "description": "Invalid currency, amount, or days parameter"},
        503: {"model": ErrorResponse, "description": "Gemini API not configured/unavailable or Frankfurter down"},
    },
    summary="AI Rate Timing & Volatility Advisor",
    description=(
        "Computes 30-day FX volatility, percentile position, and momentum from Frankfurter data, "
        "then uses Google Gemini structured JSON output to generate a grounded timing signal and strategy tip. "
        "Cached in memory for 10 minutes."
    ),
)
async def get_ai_insights(
    request: Request,
    from_currency: str = Query(..., alias="from", description="Source 3-letter currency code, e.g. INR"),
    to_currency: str = Query(..., alias="to", description="Target 3-letter currency code, e.g. USD"),
    amount: str = Query("1000", description="Positive conversion amount, e.g. 1000"),
    days: int = Query(30, ge=7, le=365, description="Historical analysis window in days (7-365)"),
) -> dict:
    advisor = request.app.state.ai
    result = await advisor.get_rate_insight(from_currency, to_currency, amount, days)
    return {"success": True, "data": result}


@router.post(
    "/api/ai/ask",
    response_model=ApiResponse[AIAskData],
    responses={
        400: {"model": ErrorResponse, "description": "Empty question or invalid currency/amount extracted"},
        503: {"model": ErrorResponse, "description": "Gemini API not configured/unavailable or Frankfurter down"},
    },
    summary="Natural-language AI FX Copilot",
    description=(
        "Parses a natural-language currency question with Gemini, grounds it against live Frankfurter rates, "
        "30-day history, and SQLite favourites/conversion history, and returns a verified natural-language answer."
    ),
)
async def ask_ai_copilot(request: Request, body: AIAskRequest) -> dict:
    advisor = request.app.state.ai
    result = await advisor.ask_copilot(body.question)
    return {"success": True, "data": result}


@router.post(
    "/api/ai/calculate",
    response_model=ApiResponse[AICalculateData],
    responses={
        400: {"model": ErrorResponse, "description": "Could not extract valid items or currency codes"},
        503: {"model": ErrorResponse, "description": "Gemini API not configured/unavailable or Frankfurter down"},
    },
    summary="AI Multi-Currency Expense & Invoice Calculator",
    description=(
        "Parses unstructured multi-currency expenses, invoices, or trip budgets using Gemini, "
        "converts every item at live/cached Frankfurter rates, and computes the exact grand total in Python."
    ),
)
async def calculate_multi_currency(request: Request, body: AICalculateRequest) -> dict:
    advisor = request.app.state.ai
    result = await advisor.calculate_basket(body.text, body.target_currency)
    return {"success": True, "data": result}

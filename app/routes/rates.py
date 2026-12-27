from __future__ import annotations

import csv
import io
from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from app.exceptions import AppError
from app.routes.auth import get_optional_user_id

router = APIRouter(tags=["Rates & Conversion"])


@router.get("/api/currencies", summary="List all 160+ supported currencies")
async def list_currencies(request: Request) -> dict:
    service = request.app.state.frankfurter
    result = await service.get_currencies()
    return {
        "success": True,
        "data": {
            "currencies": result["currencies"],
            "count": result["count"],
            "provider": result.get("provider", "ExchangeRate-API"),
            "cached": result["cached"],
            "cache_expires_at": result["cache_expires_at"],
        },
    }


@router.get("/api/rates/matrix", summary="Fetch full live rate matrix for one base currency")
async def get_rates_matrix(
    request: Request,
    base: str = Query("INR", description="Base 3-letter currency code"),
) -> dict:
    service = request.app.state.frankfurter
    data = await service.get_rates_matrix(base)
    return {"success": True, "data": data}


@router.get("/api/rates/table", summary="Paginated, searchable, sortable live exchange rate table")
async def get_rates_table(
    request: Request,
    base: str = Query("INR", description="Base 3-letter currency code"),
    search: str = Query("", description="Filter by currency code or name"),
    sort: str = Query("code", pattern="^(code|name|rate|change)$"),
    order: str = Query("asc", pattern="^(asc|desc)$"),
    page: int = Query(1, ge=1),
    limit: int = Query(25, ge=1, le=200),
) -> dict:
    service = request.app.state.frankfurter
    data = await service.get_rates_table(
        raw_base=base, search=search, sort_by=sort, order=order, page=page, limit=limit
    )
    return {"success": True, "data": data}


@router.get("/api/rates/export.csv", summary="Download live exchange rates as CSV")
async def export_rates_csv(
    request: Request,
    base: str = Query("INR", description="Base 3-letter currency code"),
) -> StreamingResponse:
    service = request.app.state.frankfurter
    table = await service.get_rates_table(raw_base=base, page=1, limit=200)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Base", "Code", "Currency Name", "Rate", "Inverse Rate", "Change %", "Date", "Provider"])
    for row in table["rates"]:
        writer.writerow(
            [
                table["base"],
                row["code"],
                row["name"],
                row["rate"],
                row["inverse_rate"],
                row["change_percent"] if row["change_percent"] is not None else "",
                table["date"],
                table["provider"],
            ]
        )
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="rupeerates-{table["base"]}-{table["date"]}.csv"'
        },
    )


@router.get("/api/rates/latest", summary="Get latest exchange rate for a currency pair")
async def get_latest_rate(
    request: Request,
    from_currency: str = Query(..., alias="from", description="Source 3-letter currency code"),
    to_currency: str = Query(..., alias="to", description="Target 3-letter currency code"),
) -> dict:
    service = request.app.state.frankfurter
    result = await service.get_latest_rate(from_currency, to_currency)
    return {"success": True, "data": result}


@router.get("/api/convert", summary="Convert an amount between two currencies and optionally save to history")
async def convert_currency(
    request: Request,
    from_currency: str = Query(..., alias="from"),
    to_currency: str = Query(..., alias="to"),
    amount: str = Query(...),
    save: bool = Query(True),
) -> dict:
    service = request.app.state.frankfurter
    repo = request.app.state.repo
    uid = get_optional_user_id(request)

    result = await service.convert(from_currency, to_currency, amount)
    history_id = None
    if save:
        history_id = repo.record_conversion(
            from_currency=result["from"],
            to_currency=result["to"],
            amount=result["amount"],
            rate=result["rate"],
            converted_amount=result["converted_amount"],
            rate_date=result["date"],
            cached=result["cached"],
            provider=result.get("provider", "ExchangeRate-API"),
            user_id=uid,
        )
        # Persist deduplicated daily snapshot
        repo.upsert_rate_snapshot(
            result["from"], result["to"], result["rate"], result["date"], result.get("provider", "ExchangeRate-API")
        )

    return {"success": True, "data": {**result, "history_id": history_id}}


@router.get("/api/rates/history", summary="Get historical daily exchange rates (1D, 7D, 1M, 3M, 6M, 1Y, 5Y)")
async def get_rate_history(
    request: Request,
    from_currency: str = Query(..., alias="from"),
    to_currency: str = Query(..., alias="to"),
    days: int | None = Query(None, ge=1, le=1825),
    range_key: str | None = Query(None, alias="range", description="1D, 7D, 1M, 3M, 6M, 1Y, or 5Y"),
) -> dict:
    service = request.app.state.frankfurter
    result = await service.get_history(from_currency, to_currency, days=days, range_key=range_key)
    return {"success": True, "data": result}


@router.get("/api/rates/compare", summary="Compare 2-5 currencies against a base currency")
async def compare_currencies(
    request: Request,
    base: str = Query("INR"),
    targets: str = Query("USD,EUR,GBP", description="Comma-separated target currency codes (max 5)"),
    days: int = Query(30, ge=7, le=1825),
) -> dict:
    codes = [c.strip().upper() for c in targets.split(",") if c.strip()]
    if not codes:
        raise AppError("Provide at least one target currency code.", status_code=400, code="MISSING_TARGETS")
    service = request.app.state.frankfurter
    data = await service.compare_currencies(base, codes, days=days)
    return {"success": True, "data": data}

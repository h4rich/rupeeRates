from __future__ import annotations

import asyncio
from fastapi import APIRouter, Path, Request, status

from app.exceptions import AppError
from app.schemas import (
    ApiResponse,
    ErrorResponse,
    FavouriteCreateRequest,
    FavouriteDeleteData,
    FavouritePairItem,
    FavouritesListData,
)

router = APIRouter(tags=["Favourites"])


async def _enrich_favourite(pair: dict, service) -> dict:
    try:
        rate_info = await service.get_latest_rate(pair["from"], pair["to"])
        return {
            **pair,
            "rate": rate_info["rate"],
            "date": rate_info["date"],
            "cached": rate_info["cached"],
            "cache_expires_at": rate_info["cache_expires_at"],
            "rate_error": None,
        }
    except AppError as exc:
        return {
            **pair,
            "rate": None,
            "date": None,
            "cached": False,
            "cache_expires_at": None,
            "rate_error": exc.message,
        }


@router.get(
    "/api/favourites",
    response_model=ApiResponse[FavouritesListData],
    summary="List all saved favourite pairs with live rates",
    description="Fetches all saved favourite currency pairs from SQLite and enriches each with its live (or 10-minute cached) rate.",
)
async def list_favourites(request: Request) -> dict:
    db = request.app.state.db
    service = request.app.state.frankfurter
    pairs = db.list_favourites()

    enriched = await asyncio.gather(*(_enrich_favourite(p, service) for p in pairs))
    return {
        "success": True,
        "data": {
            "favourites": list(enriched),
            "count": len(enriched),
        },
    }


@router.post(
    "/api/favourites",
    response_model=ApiResponse[FavouritePairItem],
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"model": ErrorResponse, "description": "Invalid or identical currencies"},
        409: {"model": ErrorResponse, "description": "Currency pair already saved"},
        503: {"model": ErrorResponse, "description": "Frankfurter API unavailable"},
    },
    summary="Save a new favourite currency pair",
    description="Validates both currency codes against Frankfurter supported currencies and saves the pair to SQLite.",
)
async def create_favourite(request: Request, body: FavouriteCreateRequest) -> dict:
    db = request.app.state.db
    service = request.app.state.frankfurter

    from_curr = await service.validate_currency(body.from_currency, "source")
    to_curr = await service.validate_currency(body.to_currency, "target")

    if from_curr == to_curr:
        raise AppError(
            f"Cannot save {from_curr} to {to_curr} as a favourite pair. Source and target currencies must be different.",
            status_code=400,
            code="IDENTICAL_CURRENCIES",
        )

    created = db.add_favourite(from_curr, to_curr)
    enriched = await _enrich_favourite(created, service)
    return {"success": True, "data": enriched}


@router.delete(
    "/api/favourites/{pair_id}",
    response_model=ApiResponse[FavouriteDeleteData],
    responses={
        400: {"model": ErrorResponse, "description": "Invalid favourite pair ID"},
        404: {"model": ErrorResponse, "description": "Favourite pair not found"},
    },
    summary="Delete a saved favourite currency pair",
    description="Deletes a favourite currency pair from SQLite by its integer ID.",
)
async def delete_favourite(
    request: Request,
    pair_id: int = Path(..., ge=1, description="Integer ID of the favourite pair"),
) -> dict:
    db = request.app.state.db
    deleted = db.delete_favourite(pair_id)
    return {"success": True, "data": deleted}

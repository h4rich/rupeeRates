from __future__ import annotations

import asyncio
from fastapi import APIRouter, Path, Request, status
from pydantic import BaseModel, ConfigDict, Field

from app.exceptions import AppError
from app.routes.auth import get_optional_user_id

router = APIRouter(tags=["Favourites"])


class FavouriteCreateBody(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])


async def _enrich_favourite(pair: dict, service) -> dict:
    try:
        rate_info = await service.get_latest_rate(pair["from"], pair["to"])
        return {
            **pair,
            "rate": rate_info["rate"],
            "date": rate_info["date"],
            "updated_at": rate_info.get("updated_at"),
            "provider": rate_info.get("provider"),
            "cached": rate_info["cached"],
            "cache_expires_at": rate_info["cache_expires_at"],
            "rate_error": None,
        }
    except AppError as exc:
        return {
            **pair,
            "rate": None,
            "date": None,
            "updated_at": None,
            "provider": None,
            "cached": False,
            "cache_expires_at": None,
            "rate_error": exc.message,
        }


@router.get("/api/favourites", summary="List saved favourite currency pairs with live rates")
async def list_favourites(request: Request) -> dict:
    repo = request.app.state.repo
    service = request.app.state.frankfurter
    uid = get_optional_user_id(request)
    pairs = repo.list_favourites(user_id=uid)
    enriched = await asyncio.gather(*(_enrich_favourite(p, service) for p in pairs))
    return {"success": True, "data": {"favourites": list(enriched), "count": len(enriched)}}


@router.post("/api/favourites", status_code=status.HTTP_201_CREATED, summary="Save a favourite currency pair")
async def create_favourite(request: Request, body: FavouriteCreateBody) -> dict:
    repo = request.app.state.repo
    service = request.app.state.frankfurter
    uid = get_optional_user_id(request)

    from_curr = await service.validate_currency(body.from_currency, "source")
    to_curr = await service.validate_currency(body.to_currency, "target")
    if from_curr == to_curr:
        raise AppError(
            f"Cannot save {from_curr} to {to_curr}. Source and target currencies must be different.",
            status_code=400,
            code="IDENTICAL_CURRENCIES",
        )

    created = repo.add_favourite(from_curr, to_curr, user_id=uid)
    enriched = await _enrich_favourite(created, service)
    return {"success": True, "data": enriched}


@router.delete("/api/favourites/{pair_id}", summary="Delete a saved favourite currency pair")
async def delete_favourite(request: Request, pair_id: int = Path(..., ge=1)) -> dict:
    uid = get_optional_user_id(request)
    deleted = request.app.state.repo.delete_favourite(pair_id, user_id=uid)
    return {"success": True, "data": deleted}

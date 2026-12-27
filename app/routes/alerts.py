from __future__ import annotations

import asyncio
from fastapi import APIRouter, Path, Request, status
from pydantic import BaseModel, ConfigDict, Field

from app.exceptions import AppError
from app.routes.auth import get_optional_user_id

router = APIRouter(tags=["Rate Alerts"])


class AlertCreateBody(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_currency: str = Field(..., alias="from", examples=["INR"])
    to_currency: str = Field(..., alias="to", examples=["USD"])
    target_rate: float = Field(..., gt=0, examples=[0.011])
    direction: str = Field("above", pattern="^(above|below)$")
    note: str | None = Field(default=None, max_length=160)


@router.get("/api/alerts", summary="List saved currency rate alerts with live trigger status")
async def list_alerts(request: Request) -> dict:
    repo = request.app.state.repo
    service = request.app.state.frankfurter
    uid = get_optional_user_id(request)
    alerts = repo.list_alerts(user_id=uid)

    async def _check(a: dict) -> dict:
        try:
            r = await service.get_latest_rate(a["from"], a["to"])
            live = r["rate"]
            reached = (
                live >= a["target_rate"] if a["direction"] == "above" else live <= a["target_rate"]
            )
            return {**a, "current_rate": live, "reached": reached}
        except AppError:
            return {**a, "current_rate": None, "reached": False}

    enriched = list(await asyncio.gather(*(_check(a) for a in alerts)))
    return {"success": True, "data": {"alerts": enriched, "count": len(enriched)}}


@router.post("/api/alerts", status_code=status.HTTP_201_CREATED, summary="Create a currency rate alert")
async def create_alert(request: Request, body: AlertCreateBody) -> dict:
    repo = request.app.state.repo
    service = request.app.state.frankfurter
    uid = get_optional_user_id(request)
    from_curr = await service.validate_currency(body.from_currency, "source")
    to_curr = await service.validate_currency(body.to_currency, "target")
    if from_curr == to_curr:
        raise AppError("Alert currencies must be different.", status_code=400, code="IDENTICAL_CURRENCIES")
    created = repo.create_alert(
        from_currency=from_curr,
        to_currency=to_curr,
        target_rate=body.target_rate,
        direction=body.direction,
        note=body.note,
        user_id=uid,
    )
    rate_info = await service.get_latest_rate(from_curr, to_curr)
    reached = (
        rate_info["rate"] >= created["target_rate"]
        if created["direction"] == "above"
        else rate_info["rate"] <= created["target_rate"]
    )
    return {"success": True, "data": {**created, "current_rate": rate_info["rate"], "reached": reached}}


@router.delete("/api/alerts/{alert_id}", summary="Delete a currency rate alert")
async def delete_alert(request: Request, alert_id: int = Path(..., ge=1)) -> dict:
    uid = get_optional_user_id(request)
    deleted = request.app.state.repo.delete_alert(alert_id, user_id=uid)
    return {"success": True, "data": deleted}

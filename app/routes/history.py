from __future__ import annotations

from fastapi import APIRouter, Request

from app.routes.auth import get_optional_user_id

router = APIRouter(tags=["History"])


@router.get("/api/history", summary="Get the last 20 conversions")
async def get_conversion_history(request: Request) -> dict:
    uid = get_optional_user_id(request)
    history = request.app.state.repo.list_history(user_id=uid)
    return {"success": True, "data": {"history": history, "count": len(history)}}


@router.delete("/api/history", summary="Clear saved conversion history")
async def clear_conversion_history(request: Request) -> dict:
    uid = get_optional_user_id(request)
    deleted_count = request.app.state.repo.clear_history(user_id=uid)
    return {"success": True, "data": {"deleted_count": deleted_count}}

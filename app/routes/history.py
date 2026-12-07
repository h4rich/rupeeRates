from __future__ import annotations

from fastapi import APIRouter, Request

from app.schemas import ApiResponse, ClearHistoryData, ConversionHistoryListData

router = APIRouter(tags=["History"])


@router.get(
    "/api/history",
    response_model=ApiResponse[ConversionHistoryListData],
    summary="Get the last 20 conversions",
    description="Returns up to the 20 most recent conversions saved automatically in SQLite, newest first.",
)
async def get_conversion_history(request: Request) -> dict:
    db = request.app.state.db
    history = db.list_history()
    return {
        "success": True,
        "data": {
            "history": history,
            "count": len(history),
        },
    }


@router.delete(
    "/api/history",
    response_model=ApiResponse[ClearHistoryData],
    summary="Clear saved conversion history",
    description="Deletes all conversion history rows from SQLite.",
)
async def clear_conversion_history(request: Request) -> dict:
    db = request.app.state.db
    deleted_count = db.clear_history()
    return {
        "success": True,
        "data": {
            "deleted_count": deleted_count,
        },
    }

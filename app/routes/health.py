from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Request

from app.schemas import ApiResponse, HealthData

router = APIRouter(tags=["System"])


@router.get(
    "/api/health",
    response_model=ApiResponse[HealthData],
    summary="Health check and cache statistics",
    description="Returns service health, SQLite connection status, and 10-minute in-memory cache stats.",
)
async def health_check(request: Request) -> dict:
    db = request.app.state.db
    service = request.app.state.frankfurter
    return {
        "success": True,
        "data": {
            "status": "ok",
            "service": "rupeerates-api",
            "database": "connected" if db.is_healthy() else "unavailable",
            "cache": service.get_cache_stats(),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    }

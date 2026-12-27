from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Request

router = APIRouter(tags=["System"])


@router.get(
    "/api/health",
    summary="Health check, database dialect, cache backend, and AI readiness",
)
async def health_check(request: Request) -> dict:
    db_mgr = request.app.state.db_manager
    service = request.app.state.frankfurter
    advisor = request.app.state.ai
    return {
        "success": True,
        "data": {
            "status": "ok",
            "service": "rupeerates-api",
            "version": request.app.state.settings.app_version,
            "database": "connected" if db_mgr.is_healthy() else "unavailable",
            "database_dialect": db_mgr.dialect,
            "cache": service.get_cache_stats(),
            "ai": advisor.status(),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
    }

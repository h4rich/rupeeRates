from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.cache import MemoryCache
from app.config import Settings, default_settings
from app.database import Database
from app.exceptions import register_exception_handlers
from app.routes import ai, favourites, health, history, rates
from app.services.frankfurter import FrankfurterService
from app.services.gemini_advisor import GeminiFXService

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"






def create_app(
    settings: Settings = default_settings,
    frankfurter_service: FrankfurterService | None = None,
    ai_service: GeminiFXService | None = None,
) -> FastAPI:
    db = Database(settings.db_path, history_limit=settings.history_limit)
    db.init_db()

    service = frankfurter_service or FrankfurterService(
        base_url=settings.frankfurter_base_url,
        cache=MemoryCache(default_ttl_seconds=settings.cache_ttl_seconds),
        timeout_seconds=settings.request_timeout_seconds,
    )

    advisor = ai_service or GeminiFXService(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        frankfurter=service,
        db=db,
        cache=service.cache,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.db.init_db()
        yield

    application = FastAPI(
        title="RupeeRates API",
        version="1.1.0",
        description=(
            "Currency converter and rate tracker backed by the Frankfurter API, "
            "SQLite persistence, a 10-minute in-memory rate cache, and Google Gemini AI FX Copilot."
        ),
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )

    application.state.settings = settings
    application.state.db = db
    application.state.frankfurter = service
    application.state.ai = advisor

    register_exception_handlers(application)

    application.include_router(health.router)
    application.include_router(rates.router)
    application.include_router(favourites.router)
    application.include_router(history.router)
    application.include_router(ai.router)

    if STATIC_DIR.exists():
        application.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

        @application.get("/", include_in_schema=False)
        async def serve_dashboard():
            return FileResponse(
                str(STATIC_DIR / "index.html"),
                headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
            )

    return application


app = create_app()

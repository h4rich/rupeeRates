from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import Settings, default_settings
from app.core.rate_limit import RateLimitMiddleware
from app.db.repositories import Repository
from app.db.session import SQLDatabaseManager
from app.exceptions import register_exception_handlers
from app.routes import ai, alerts, auth, favourites, health, history, rates
from app.services.cache import CacheService
from app.services.currency_service import CurrencyService
from app.services.gemini_advisor import GeminiFXService

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response


def create_app(
    settings: Settings = default_settings,
    frankfurter_service: CurrencyService | None = None,
    ai_service: GeminiFXService | None = None,
) -> FastAPI:
    db_url = settings.database_url
    # Support legacy tests that override only settings.db_path
    if settings.db_path != default_settings.db_path and db_url == default_settings.database_url:
        db_url = f"sqlite:///{Path(settings.db_path).as_posix()}"

    db_manager = SQLDatabaseManager(
        db_url,
        pool_size=settings.db_pool_size,
        max_overflow=settings.db_max_overflow,
    )
    db_manager.init_db()
    repo = Repository(db_manager, history_limit=settings.history_limit)

    cache_service = CacheService(
        redis_url=settings.redis_url,
        default_ttl_seconds=settings.cache_ttl_seconds,
    )

    service = frankfurter_service or CurrencyService(
        exchangerate_base_url=settings.exchangerate_api_base_url,
        frankfurter_base_url=settings.frankfurter_base_url,
        cache=cache_service,
        timeout_seconds=settings.request_timeout_seconds,
        max_retries=settings.provider_max_retries,
        rates_ttl_seconds=settings.cache_ttl_seconds,
        currencies_ttl_seconds=settings.currencies_ttl_seconds,
        history_ttl_seconds=settings.history_ttl_seconds,
        log_callback=repo.log_api_call,
    )

    # Ensure GeminiFXService uses the underlying MemoryCache interface
    advisor_cache = service.cache.memory if hasattr(service.cache, "memory") else service.cache
    advisor = ai_service or GeminiFXService(
        api_key=settings.gemini_api_key,
        model=settings.gemini_model,
        frankfurter=service,
        db=repo,
        cache=advisor_cache,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        db_manager.init_db()
        await cache_service.connect()
        try:
            yield
        finally:
            if hasattr(service, "close"):
                await service.close()
            await cache_service.close()
            db_manager.dispose()

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "High-performance multi-page FX platform API powered by FastAPI, SQLAlchemy 2.0 (PostgreSQL), "
            "Redis/in-memory caching, 160+ live currencies (ExchangeRate-API + Frankfurter fallback), "
            "real ECB historical time series, and Google Gemini AI."
        ),
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.add_middleware(RateLimitMiddleware, max_requests_per_minute=settings.rate_limit_per_minute)
    application.add_middleware(SecurityHeadersMiddleware)

    application.state.settings = settings
    application.state.db_manager = db_manager
    application.state.db = repo
    application.state.repo = repo
    application.state.cache = cache_service
    application.state.frankfurter = service
    application.state.ai = advisor

    register_exception_handlers(application)

    application.include_router(health.router)
    application.include_router(auth.router)
    application.include_router(rates.router)
    application.include_router(favourites.router)
    application.include_router(history.router)
    application.include_router(alerts.router)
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

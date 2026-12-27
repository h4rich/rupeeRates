from dataclasses import dataclass
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / ".env")


def _parse_csv(raw: str) -> tuple[str, ...]:
    return tuple(item.strip() for item in raw.split(",") if item.strip())


@dataclass(frozen=True)
class Settings:
    app_name: str = "RupeeRates API"
    app_version: str = "2.0.0"
    environment: str = os.getenv("ENVIRONMENT", "development").strip().lower()

    # Database (PostgreSQL primary; SQLite fallback for zero-config local/test runs)
    database_url: str = os.getenv(
        "DATABASE_URL",
        f"sqlite:///{(BASE_DIR / os.getenv('RUPEERATES_DB_PATH', 'rupeerates.db')).as_posix()}",
    ).strip()
    db_path: Path = Path(os.getenv("RUPEERATES_DB_PATH", str(BASE_DIR / "rupeerates.db")))
    db_pool_size: int = int(os.getenv("DB_POOL_SIZE", "10"))
    db_max_overflow: int = int(os.getenv("DB_MAX_OVERFLOW", "20"))

    # Cache (Redis optional; automatic thread-safe in-memory TTL fallback)
    redis_url: str = os.getenv("REDIS_URL", "").strip()
    cache_ttl_seconds: int = int(os.getenv("CACHE_TTL_SECONDS", "600"))
    currencies_ttl_seconds: int = int(os.getenv("CURRENCIES_TTL_SECONDS", "21600"))  # 6 hours
    history_ttl_seconds: int = int(os.getenv("HISTORY_TTL_SECONDS", "1800"))  # 30 minutes

    # Currency FX API providers
    exchangerate_api_base_url: str = os.getenv(
        "EXCHANGERATE_API_BASE_URL", "https://open.er-api.com/v6"
    ).rstrip("/")
    frankfurter_base_url: str = os.getenv(
        "FRANKFURTER_BASE_URL", "https://api.frankfurter.dev/v1"
    ).rstrip("/")
    request_timeout_seconds: float = float(os.getenv("REQUEST_TIMEOUT_SECONDS", "8.0"))
    provider_max_retries: int = int(os.getenv("PROVIDER_MAX_RETRIES", "2"))

    # Limits & security
    history_limit: int = 20
    cors_origins: tuple[str, ...] = _parse_csv(
        os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://localhost:8000,http://127.0.0.1:8000")
    )
    rate_limit_per_minute: int = int(os.getenv("RATE_LIMIT_PER_MINUTE", "120"))
    jwt_secret: str = os.getenv("JWT_SECRET", "dev-change-me-in-production-rupeerates-secret").strip()
    jwt_ttl_hours: int = int(os.getenv("JWT_TTL_HOURS", "168"))  # 7 days

    # Google Gemini AI
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"


default_settings = Settings()

from dataclasses import dataclass
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    db_path: Path = Path(os.getenv("RUPEERATES_DB_PATH", str(BASE_DIR / "rupeerates.db")))
    frankfurter_base_url: str = os.getenv(
        "FRANKFURTER_BASE_URL", "https://api.frankfurter.dev/v1"
    ).rstrip("/")
    cache_ttl_seconds: int = int(os.getenv("CACHE_TTL_SECONDS", "600"))
    request_timeout_seconds: float = float(os.getenv("REQUEST_TIMEOUT_SECONDS", "8.0"))
    history_limit: int = 20


default_settings = Settings()

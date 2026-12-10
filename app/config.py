from dataclasses import dataclass
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    db_path: Path = Path(os.getenv("RUPEERATES_DB_PATH", str(BASE_DIR / "rupeerates.db")))
    frankfurter_base_url: str = os.getenv(
        "FRANKFURTER_BASE_URL", "https://api.frankfurter.dev/v1"
    ).rstrip("/")
    cache_ttl_seconds: int = int(os.getenv("CACHE_TTL_SECONDS", "600"))
    request_timeout_seconds: float = float(os.getenv("REQUEST_TIMEOUT_SECONDS", "8.0"))
    history_limit: int = 20
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"


default_settings = Settings()

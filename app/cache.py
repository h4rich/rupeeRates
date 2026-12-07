from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import threading
import time
from typing import Any


@dataclass
class CacheHit:
    value: Any
    expires_at_iso: str
    remaining_seconds: float


class MemoryCache:
    """Thread-safe in-memory TTL cache (defaults to 10 minutes / 600 seconds)."""

    def __init__(self, default_ttl_seconds: int = 600) -> None:
        self.default_ttl_seconds = default_ttl_seconds
        self._store: dict[str, tuple[Any, float, str]] = {}
        self._lock = threading.Lock()
        self._hits = 0
        self._misses = 0

    def get(self, key: str) -> CacheHit | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self._misses += 1
                return None

            value, expires_mono, expires_iso = entry
            if now >= expires_mono:
                del self._store[key]
                self._misses += 1
                return None

            self._hits += 1
            return CacheHit(
                value=value,
                expires_at_iso=expires_iso,
                remaining_seconds=round(expires_mono - now, 2),
            )

    def set(self, key: str, value: Any, ttl_seconds: int | None = None) -> str:
        ttl = self.default_ttl_seconds if ttl_seconds is None else ttl_seconds
        expires_mono = time.monotonic() + ttl
        expires_iso = (datetime.now(timezone.utc) + timedelta(seconds=ttl)).isoformat()
        with self._lock:
            self._store[key] = (value, expires_mono, expires_iso)
        return expires_iso

    def clear(self) -> None:
        with self._lock:
            self._store.clear()
            self._hits = 0
            self._misses = 0

    def stats(self) -> dict[str, int]:
        now = time.monotonic()
        with self._lock:
            expired_keys = [k for k, (_, exp, _) in self._store.items() if now >= exp]
            for k in expired_keys:
                del self._store[k]
            return {
                "entries": len(self._store),
                "hits": self._hits,
                "misses": self._misses,
                "ttl_seconds": self.default_ttl_seconds,
            }

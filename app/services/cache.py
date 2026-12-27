from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from typing import Any

from app.cache import MemoryCache

try:
    import redis.asyncio as aioredis
except ImportError:  # pragma: no cover
    aioredis = None


class CacheService:
    """Two-tier cache: optional Redis with automatic thread-safe in-memory TTL fallback."""

    def __init__(self, redis_url: str = "", default_ttl_seconds: int = 600) -> None:
        self.redis_url = (redis_url or "").strip()
        self.default_ttl_seconds = default_ttl_seconds
        self.memory = MemoryCache(default_ttl_seconds=default_ttl_seconds)
        self._redis = None
        self.backend = "memory"

    async def connect(self) -> None:
        if not self.redis_url or aioredis is None:
            self.backend = "memory"
            return
        try:
            client = aioredis.from_url(
                self.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=2.0,
            )
            await client.ping()
            self._redis = client
            self.backend = "redis+memory"
        except Exception:
            self._redis = None
            self.backend = "memory"

    async def close(self) -> None:
        if self._redis is not None:
            try:
                await self._redis.aclose()
            except Exception:
                pass
            self._redis = None

    async def get_json(self, key: str) -> tuple[Any | None, str | None]:
        mem_hit = self.memory.get(key)
        if mem_hit is not None:
            return mem_hit.value, mem_hit.expires_at_iso

        if self._redis is not None:
            try:
                raw = await self._redis.get(key)
                if raw is not None:
                    data = json.loads(raw)
                    ttl = await self._redis.ttl(key)
                    ttl_s = ttl if isinstance(ttl, int) and ttl > 0 else self.default_ttl_seconds
                    expires_iso = self.memory.set(key, data, ttl_seconds=ttl_s)
                    return data, expires_iso
            except Exception:
                pass

        return None, None

    async def set_json(self, key: str, value: Any, ttl_seconds: int | None = None) -> str:
        ttl = self.default_ttl_seconds if ttl_seconds is None else ttl_seconds
        expires_iso = self.memory.set(key, value, ttl_seconds=ttl)
        if self._redis is not None:
            try:
                await self._redis.set(key, json.dumps(value), ex=ttl)
            except Exception:
                pass
        return expires_iso

    def stats(self) -> dict[str, Any]:
        mem_stats = self.memory.stats()
        return {
            **mem_stats,
            "backend": self.backend,
        }

    def clear(self) -> None:
        self.memory.clear()


def expires_in(ttl_seconds: int) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds)).isoformat()

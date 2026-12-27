from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import delete, desc, select
from sqlalchemy.exc import IntegrityError

from app.db.models import (
    ApiLog,
    ConversionHistory,
    CurrencyRate,
    FavoriteCurrency,
    RateAlert,
    User,
    UserPreference,
)
from app.db.session import SQLDatabaseManager
from app.exceptions import AppError


class Repository:
    """Clean data-access layer backed by SQLAlchemy 2.0 (PostgreSQL or SQLite)."""

    def __init__(self, db_manager: SQLDatabaseManager, history_limit: int = 20) -> None:
        self.db = db_manager
        self.history_limit = history_limit

    def is_healthy(self) -> bool:
        return self.db.is_healthy()

    # ---------- Users & Preferences ----------
    def create_user(self, email: str, full_name: str, password_hash: str) -> dict[str, Any]:
        normalized_email = email.strip().lower()
        with self.db.session() as session:
            exists = session.execute(select(User).where(User.email == normalized_email)).scalar_one_or_none()
            if exists is not None:
                raise AppError(
                    "An account with this email already exists.",
                    status_code=409,
                    code="EMAIL_ALREADY_EXISTS",
                )
            user = User(email=normalized_email, full_name=full_name.strip(), password_hash=password_hash)
            session.add(user)
            session.flush()
            pref = UserPreference(user_id=user.id, base_currency="INR", theme="light", decimal_precision=4)
            session.add(pref)
            session.flush()
            return {
                "id": user.id,
                "email": user.email,
                "full_name": user.full_name,
                "created_at": user.created_at.isoformat(),
            }

    def get_user_by_email(self, email: str) -> User | None:
        with self.db.session() as session:
            return session.execute(
                select(User).where(User.email == email.strip().lower())
            ).scalar_one_or_none()

    def get_user_by_id(self, user_id: int) -> dict[str, Any] | None:
        with self.db.session() as session:
            user = session.get(User, user_id)
            if user is None:
                return None
            return {
                "id": user.id,
                "email": user.email,
                "full_name": user.full_name,
                "created_at": user.created_at.isoformat(),
            }

    def get_preferences(self, user_id: int) -> dict[str, Any]:
        with self.db.session() as session:
            pref = session.execute(
                select(UserPreference).where(UserPreference.user_id == user_id)
            ).scalar_one_or_none()
            if pref is None:
                pref = UserPreference(user_id=user_id, base_currency="INR", theme="light", decimal_precision=4)
                session.add(pref)
                session.flush()
            return {
                "base_currency": pref.base_currency,
                "theme": pref.theme,
                "decimal_precision": pref.decimal_precision,
                "updated_at": pref.updated_at.isoformat(),
            }

    def update_preferences(
        self,
        user_id: int,
        *,
        base_currency: str | None = None,
        theme: str | None = None,
        decimal_precision: int | None = None,
    ) -> dict[str, Any]:
        with self.db.session() as session:
            pref = session.execute(
                select(UserPreference).where(UserPreference.user_id == user_id)
            ).scalar_one_or_none()
            if pref is None:
                pref = UserPreference(user_id=user_id)
                session.add(pref)
            if base_currency:
                pref.base_currency = base_currency.upper()
            if theme in ("light", "dark"):
                pref.theme = theme
            if decimal_precision is not None and 2 <= decimal_precision <= 6:
                pref.decimal_precision = decimal_precision
            pref.updated_at = datetime.now(timezone.utc)
            session.flush()
            return {
                "base_currency": pref.base_currency,
                "theme": pref.theme,
                "decimal_precision": pref.decimal_precision,
                "updated_at": pref.updated_at.isoformat(),
            }

    # ---------- Favourites / Watchlist ----------
    def list_favourites(self, user_id: int | None = None) -> list[dict[str, Any]]:
        with self.db.session() as session:
            stmt = select(FavoriteCurrency).order_by(desc(FavoriteCurrency.id))
            if user_id is not None:
                stmt = stmt.where(FavoriteCurrency.user_id == user_id)
            else:
                stmt = stmt.where(FavoriteCurrency.user_id.is_(None))
            rows = session.execute(stmt).scalars().all()
            return [
                {
                    "id": row.id,
                    "from": row.from_currency,
                    "to": row.to_currency,
                    "created_at": row.created_at.isoformat(),
                }
                for row in rows
            ]

    def add_favourite(
        self, from_currency: str, to_currency: str, user_id: int | None = None
    ) -> dict[str, Any]:
        with self.db.session() as session:
            # Explicit duplicate check (SQLite treats NULL != NULL in UNIQUE constraints)
            dup_stmt = select(FavoriteCurrency).where(
                FavoriteCurrency.from_currency == from_currency,
                FavoriteCurrency.to_currency == to_currency,
            )
            if user_id is not None:
                dup_stmt = dup_stmt.where(FavoriteCurrency.user_id == user_id)
            else:
                dup_stmt = dup_stmt.where(FavoriteCurrency.user_id.is_(None))
            if session.execute(dup_stmt).scalar_one_or_none() is not None:
                raise AppError(
                    f"{from_currency} to {to_currency} is already saved in your watchlist.",
                    status_code=409,
                    code="PAIR_ALREADY_EXISTS",
                )

            item = FavoriteCurrency(
                user_id=user_id,
                from_currency=from_currency,
                to_currency=to_currency,
            )
            try:
                session.add(item)
                session.flush()
            except IntegrityError as exc:
                raise AppError(
                    f"{from_currency} to {to_currency} is already saved in your watchlist.",
                    status_code=409,
                    code="PAIR_ALREADY_EXISTS",
                ) from exc
            return {
                "id": item.id,
                "from": item.from_currency,
                "to": item.to_currency,
                "created_at": item.created_at.isoformat(),
            }

    def delete_favourite(self, pair_id: int, user_id: int | None = None) -> dict[str, Any]:
        with self.db.session() as session:
            item = session.get(FavoriteCurrency, pair_id)
            if item is None or (user_id is not None and item.user_id != user_id):
                raise AppError(
                    f"Watchlist pair with id {pair_id} was not found.",
                    status_code=404,
                    code="FAVOURITE_NOT_FOUND",
                )
            deleted = {"deleted_id": item.id, "from": item.from_currency, "to": item.to_currency}
            session.delete(item)
            return deleted

    # ---------- Conversion History (capped at last 20 per scope) ----------
    def record_conversion(
        self,
        *,
        from_currency: str,
        to_currency: str,
        amount: float,
        rate: float,
        converted_amount: float,
        rate_date: str,
        cached: bool,
        provider: str = "ExchangeRate-API",
        user_id: int | None = None,
    ) -> int:
        with self.db.session() as session:
            row = ConversionHistory(
                user_id=user_id,
                from_currency=from_currency,
                to_currency=to_currency,
                amount=amount,
                rate=rate,
                converted_amount=converted_amount,
                rate_date=rate_date,
                provider=provider,
                cached=cached,
            )
            session.add(row)
            session.flush()
            history_id = row.id

            # Retain only latest `history_limit` conversions
            scope_stmt = select(ConversionHistory.id).order_by(desc(ConversionHistory.id))
            if user_id is not None:
                scope_stmt = scope_stmt.where(ConversionHistory.user_id == user_id)
            else:
                scope_stmt = scope_stmt.where(ConversionHistory.user_id.is_(None))
            ids_to_keep = session.execute(scope_stmt.limit(self.history_limit)).scalars().all()
            if ids_to_keep:
                del_stmt = delete(ConversionHistory).where(ConversionHistory.id.notin_(ids_to_keep))
                if user_id is not None:
                    del_stmt = del_stmt.where(ConversionHistory.user_id == user_id)
                else:
                    del_stmt = del_stmt.where(ConversionHistory.user_id.is_(None))
                session.execute(del_stmt)
            return int(history_id)

    def list_history(self, user_id: int | None = None) -> list[dict[str, Any]]:
        with self.db.session() as session:
            stmt = select(ConversionHistory).order_by(desc(ConversionHistory.id)).limit(self.history_limit)
            if user_id is not None:
                stmt = stmt.where(ConversionHistory.user_id == user_id)
            else:
                stmt = stmt.where(ConversionHistory.user_id.is_(None))
            rows = session.execute(stmt).scalars().all()
            return [
                {
                    "id": row.id,
                    "from": row.from_currency,
                    "to": row.to_currency,
                    "amount": row.amount,
                    "rate": row.rate,
                    "converted_amount": row.converted_amount,
                    "rate_date": row.rate_date,
                    "provider": row.provider,
                    "cached": bool(row.cached),
                    "created_at": row.created_at.isoformat(),
                }
                for row in rows
            ]

    def clear_history(self, user_id: int | None = None) -> int:
        with self.db.session() as session:
            stmt = delete(ConversionHistory)
            if user_id is not None:
                stmt = stmt.where(ConversionHistory.user_id == user_id)
            else:
                stmt = stmt.where(ConversionHistory.user_id.is_(None))
            result = session.execute(stmt)
            return int(result.rowcount or 0)

    # ---------- Rate Alerts ----------
    def list_alerts(self, user_id: int | None = None) -> list[dict[str, Any]]:
        with self.db.session() as session:
            stmt = select(RateAlert).order_by(desc(RateAlert.id))
            if user_id is not None:
                stmt = stmt.where(RateAlert.user_id == user_id)
            else:
                stmt = stmt.where(RateAlert.user_id.is_(None))
            rows = session.execute(stmt).scalars().all()
            return [
                {
                    "id": r.id,
                    "from": r.from_currency,
                    "to": r.to_currency,
                    "target_rate": r.target_rate,
                    "direction": r.direction,
                    "note": r.note,
                    "is_active": bool(r.is_active),
                    "triggered_at": r.triggered_at.isoformat() if r.triggered_at else None,
                    "created_at": r.created_at.isoformat(),
                }
                for r in rows
            ]

    def create_alert(
        self,
        *,
        from_currency: str,
        to_currency: str,
        target_rate: float,
        direction: str,
        note: str | None = None,
        user_id: int | None = None,
    ) -> dict[str, Any]:
        with self.db.session() as session:
            alert = RateAlert(
                user_id=user_id,
                from_currency=from_currency,
                to_currency=to_currency,
                target_rate=target_rate,
                direction=direction,
                note=note.strip()[:160] if note else None,
                is_active=True,
            )
            session.add(alert)
            session.flush()
            return {
                "id": alert.id,
                "from": alert.from_currency,
                "to": alert.to_currency,
                "target_rate": alert.target_rate,
                "direction": alert.direction,
                "note": alert.note,
                "is_active": True,
                "triggered_at": None,
                "created_at": alert.created_at.isoformat(),
            }

    def delete_alert(self, alert_id: int, user_id: int | None = None) -> dict[str, Any]:
        with self.db.session() as session:
            alert = session.get(RateAlert, alert_id)
            if alert is None or (user_id is not None and alert.user_id != user_id):
                raise AppError("Rate alert not found.", status_code=404, code="ALERT_NOT_FOUND")
            deleted = {"deleted_id": alert.id}
            session.delete(alert)
            return deleted

    # ---------- Deduplicated Rate Snapshots & API Logs ----------
    def upsert_rate_snapshot(
        self, base: str, target: str, rate: float, rate_date_str: str, provider: str
    ) -> None:
        try:
            d = date.fromisoformat(rate_date_str[:10])
        except ValueError:
            return
        with self.db.session() as session:
            existing = session.execute(
                select(CurrencyRate).where(
                    CurrencyRate.base_currency == base,
                    CurrencyRate.target_currency == target,
                    CurrencyRate.rate_date == d,
                )
            ).scalar_one_or_none()
            if existing is None:
                session.add(
                    CurrencyRate(
                        base_currency=base,
                        target_currency=target,
                        rate=rate,
                        rate_date=d,
                        provider=provider,
                    )
                )
            else:
                existing.rate = rate
                existing.provider = provider
                existing.fetched_at = datetime.now(timezone.utc)

    def log_api_call(
        self,
        provider: str,
        endpoint: str,
        status_code: int | None,
        latency_ms: float,
        cache_hit: bool,
        error_message: str | None = None,
    ) -> None:
        with self.db.session() as session:
            session.add(
                ApiLog(
                    provider=provider,
                    endpoint=endpoint[:255],
                    status_code=status_code,
                    latency_ms=latency_ms,
                    cache_hit=cache_hit,
                    error_message=error_message[:255] if error_message else None,
                )
            )

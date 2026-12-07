from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Iterator

from app.exceptions import AppError


class Database:
    """SQLite persistence for favourite currency pairs and the last 20 conversions."""

    def __init__(self, db_path: Path, history_limit: int = 20) -> None:
        self.db_path = Path(db_path)
        self.history_limit = history_limit

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS favourite_pairs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    from_currency TEXT NOT NULL,
                    to_currency TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    UNIQUE(from_currency, to_currency)
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS conversion_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    from_currency TEXT NOT NULL,
                    to_currency TEXT NOT NULL,
                    amount REAL NOT NULL,
                    rate REAL NOT NULL,
                    converted_amount REAL NOT NULL,
                    rate_date TEXT NOT NULL,
                    cached INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                )
                """
            )

    def is_healthy(self) -> bool:
        try:
            with self._connect() as conn:
                conn.execute("SELECT 1")
            return True
        except sqlite3.Error:
            return False

    def list_favourites(self) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, from_currency, to_currency, created_at
                FROM favourite_pairs
                ORDER BY id DESC
                """
            ).fetchall()
        return [
            {
                "id": row["id"],
                "from": row["from_currency"],
                "to": row["to_currency"],
                "created_at": row["created_at"],
            }
            for row in rows
        ]

    def add_favourite(self, from_currency: str, to_currency: str) -> dict:
        created_at = datetime.now(timezone.utc).isoformat()
        try:
            with self._connect() as conn:
                cursor = conn.execute(
                    """
                    INSERT INTO favourite_pairs (from_currency, to_currency, created_at)
                    VALUES (?, ?, ?)
                    """,
                    (from_currency, to_currency, created_at),
                )
                pair_id = cursor.lastrowid
        except sqlite3.IntegrityError as exc:
            raise AppError(
                f"{from_currency} to {to_currency} is already saved in your favourites.",
                status_code=409,
                code="PAIR_ALREADY_EXISTS",
            ) from exc

        return {
            "id": pair_id,
            "from": from_currency,
            "to": to_currency,
            "created_at": created_at,
        }

    def delete_favourite(self, pair_id: int) -> dict:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT id, from_currency, to_currency
                FROM favourite_pairs
                WHERE id = ?
                """,
                (pair_id,),
            ).fetchone()

            if row is None:
                raise AppError(
                    f"Favourite pair with id {pair_id} was not found.",
                    status_code=404,
                    code="FAVOURITE_NOT_FOUND",
                )

            conn.execute("DELETE FROM favourite_pairs WHERE id = ?", (pair_id,))

        return {
            "deleted_id": row["id"],
            "from": row["from_currency"],
            "to": row["to_currency"],
        }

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
    ) -> int:
        created_at = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO conversion_history (
                    from_currency, to_currency, amount, rate, converted_amount,
                    rate_date, cached, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    from_currency,
                    to_currency,
                    amount,
                    rate,
                    converted_amount,
                    rate_date,
                    1 if cached else 0,
                    created_at,
                ),
            )
            history_id = cursor.lastrowid

            # Keep only the most recent 20 conversions
            conn.execute(
                """
                DELETE FROM conversion_history
                WHERE id NOT IN (
                    SELECT id FROM conversion_history
                    ORDER BY id DESC
                    LIMIT ?
                )
                """,
                (self.history_limit,),
            )
        return int(history_id)

    def list_history(self) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, from_currency, to_currency, amount, rate, converted_amount,
                       rate_date, cached, created_at
                FROM conversion_history
                ORDER BY id DESC
                LIMIT ?
                """,
                (self.history_limit,),
            ).fetchall()

        return [
            {
                "id": row["id"],
                "from": row["from_currency"],
                "to": row["to_currency"],
                "amount": row["amount"],
                "rate": row["rate"],
                "converted_amount": row["converted_amount"],
                "rate_date": row["rate_date"],
                "cached": bool(row["cached"]),
                "created_at": row["created_at"],
            }
            for row in rows
        ]

    def clear_history(self) -> int:
        with self._connect() as conn:
            cursor = conn.execute("DELETE FROM conversion_history")
            return cursor.rowcount

# RupeeRates v2.0 — Multi-Page Fintech FX Platform

**RupeeRates** is a high-performance, multi-page currency converter and FX analytics platform built with **FastAPI**, **SQLAlchemy 2.0 (PostgreSQL)**, **Alembic**, **Redis** (with in-memory TTL fallback), **Next.js (App Router, TypeScript, Tailwind CSS, TanStack Query, Recharts)**, and **Google Gemini AI**.

---

## Key Improvements & Measured Performance

| Metric | Before (v1.0) | After (v2.0) |
| --- | --- | --- |
| Supported currencies | 30 (Frankfurter only) | **166** (`ExchangeRate-API` + Frankfurter fallback) |
| HTTP client | New `httpx.AsyncClient()` per request | **Shared pooled `httpx.AsyncClient`** + keep-alive |
| Amount-change behavior | Network call on every keystroke | **0 network calls** (local math on cached matrix) |
| `/api/currencies` latency | Unpooled | Cold `2494.7 ms` → Cached **`2.9 ms`** |
| `/api/rates/matrix?base=INR` | Single pair only | Cold `268.8 ms` → Cached **`4.7 ms`** (all 166 rates) |
| Concurrency protection | None | **In-flight request deduplication** + retry w/ exponential backoff |
| Architecture | Single-page HTML | **7-page Next.js App Router** platform |
| Database | Raw `sqlite3` per call | **SQLAlchemy 2.0** (PostgreSQL pooling + Alembic migrations) |
| Caching | Memory only | **Two-tier Redis + thread-safe in-memory TTL** |

---

## Multi-Page Frontend (`frontend/`)

1. **`/` — Dashboard:** Quick converter, live 30-day trend chart, live market overview cards, popular pairs, and quick tool navigation.
2. **`/convert` — Currency Converter:** Searchable 166-currency dropdown with flags, instant local conversion, decimal precision selector (`2` / `4` / `6`), swap, copy result, shareable URL (`?from=INR&to=USD&amount=1000`), and database conversion history.
3. **`/rates` — Live Exchange Rates Table:** Search, sort (code, name, rate, 1D change %), pagination, loading skeletons, and **CSV Export** (`/api/rates/export.csv`).
4. **`/charts` — Historical Currency Charts:** Interactive Recharts area chart across **`1D` / `7D` / `1M` / `3M` / `6M` / `1Y` / `5Y`** ranges using real ECB historical rates via Frankfurter (never fabricated).
5. **`/compare` — Currency Comparison:** Compare 2–5 currencies side by side with indexed performance charts (`start = 100`) and comparison tables.
6. **`/watchlist` — Favorites, Rate Alerts & Preferences:** Save/remove favorite pairs, create live-evaluated target rate alerts, save preferred base currency (local for anonymous users, synced to PostgreSQL when signed in via optional account auth).
7. **`/about` — About & Legal:** How conversion works, data sources, privacy policy, and terms & conditions.

---

## Project Structure

```text
rupeerates/
├── app/
│   ├── main.py                      # FastAPI app, lifespan, CORS, rate limit, security headers
│   ├── core/
│   │   ├── config.py                # Env settings (PostgreSQL, Redis, FX providers, JWT, Gemini)
│   │   ├── security.py              # scrypt password hashing + HS256 JWT auth
│   │   └── rate_limit.py            # Sliding-window per-IP rate limiter
│   ├── db/
│   │   ├── models.py                # SQLAlchemy 2.0 models (users, user_preferences, currency_rates, conversion_history, favorite_currencies, rate_alerts, api_logs)
│   │   ├── session.py               # Connection pooling (PostgreSQL / SQLite fallback)
│   │   └── repositories.py          # Clean ORM data-access layer
│   ├── services/
│   │   ├── cache.py                 # Two-tier Redis + in-memory TTL cache
│   │   ├── currency_service.py      # Pooled httpx, retry/backoff, dedup, 166 currencies, comparison
│   │   ├── frankfurter.py           # Legacy compatible Frankfurter service
│   │   └── gemini_advisor.py        # Grounded Gemini AI insights, expense calculator & Q&A
│   └── routes/
│       ├── health.py                # GET /api/health
│       ├── auth.py                  # POST /api/auth/register, /login, GET /me, GET/PUT /preferences
│       ├── rates.py                 # /currencies, /rates/matrix, /rates/table, /rates/export.csv, /rates/history, /rates/compare, /convert
│       ├── favourites.py            # GET/POST/DELETE /api/favourites
│       ├── history.py               # GET/DELETE /api/history
│       ├── alerts.py                # GET/POST/DELETE /api/alerts
│       └── ai.py                    # /api/ai/insights, /api/ai/calculate, /api/ai/ask
├── alembic/                         # PostgreSQL schema migrations
│   └── versions/0001_initial_schema.py
├── alembic.ini
├── frontend/                        # Next.js 15 + TypeScript + Tailwind CSS + Recharts + TanStack Query
│   ├── src/app/                     # 7 multi-page App Router pages
│   ├── src/components/              # Navbar, Footer, CurrencySelect, RateChart, Providers
│   ├── src/lib/                     # Typed API client, currency flags/formatters, local prefs
│   └── Dockerfile
├── tests/
│   ├── test_api.py                  # Core FX, AI, cache, and legacy compatibility tests
│   └── test_v2.py                   # v2 matrix, fallback, dedup, table, CSV, compare, auth & alerts tests
├── Dockerfile
├── docker-compose.yml               # PostgreSQL 16 + Redis 7 + FastAPI + Next.js
├── .env.example
└── requirements.txt
```

---

## Local Development

### Option A: Quick Start (Zero External DB Setup)
FastAPI automatically falls back to SQLite + in-memory caching when PostgreSQL/Redis aren't configured:

```powershell
# Backend
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Frontend (separate terminal)
cd frontend
npm install
npm run dev
```

Open:
- Next.js Fintech App: `http://localhost:3000`
- FastAPI Swagger Docs: `http://localhost:8000/docs`

### Option B: Full Production Stack (PostgreSQL 16 + Redis 7 + Docker Compose)

```bash
cp .env.example .env
# Edit .env with your JWT_SECRET and optional GEMINI_API_KEY
docker compose up --build
```

### Database Migrations (PostgreSQL + Alembic)

```bash
alembic upgrade head
```

---

## Running Tests

```powershell
.\.venv\Scripts\pytest.exe -v
```

Currently verified: **17 passed** (`tests/test_api.py` + `tests/test_v2.py`), covering conversion math, caching, fallback providers, in-flight request deduplication, rate table search/pagination, CSV export, multi-currency comparison, JWT auth, preferences, rate alerts, Gemini AI endpoints, and OpenAPI `/docs` schemas.

---

## Environment Variables

See [`.env.example`](.env.example) for the complete list (`DATABASE_URL`, `REDIS_URL`, `EXCHANGERATE_API_BASE_URL`, `FRANKFURTER_BASE_URL`, `CACHE_TTL_SECONDS`, `CORS_ORIGINS`, `RATE_LIMIT_PER_MINUTE`, `JWT_SECRET`, `GEMINI_API_KEY`, `GEMINI_MODEL`).

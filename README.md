# RupeeRates

**RupeeRates** is a responsive currency converter, rate tracker, and **Google Gemini AI FX Copilot** built with **Python (FastAPI)**, **SQLite**, **Chart.js**, and the free **[Frankfurter API](https://frankfurter.dev/)** (no API key required for live rates).

---

## Screenshots

### Dashboard, Converter & 30-Day Rate Trend
![RupeeRates Dashboard Overview](sc1.png)

### Supported Currencies & 10-Minute Memory Cache
![RupeeRates Currency Dropdown and Cache Badge](sc2.png)

### Favourite Pairs & Recent Conversions (Last 20)
![RupeeRates Conversion History](sc3.png)

---

## How RupeeRates Works

![How RupeeRates Works](docs/how-it-works.svg)

### Request & Data Lifecycle

1. **Supported Currencies (`GET /api/currencies`)**
   - On page load, `static/app.js` requests `/api/currencies`.
   - `FrankfurterService.get_currencies()` (`app/services/frankfurter.py`) checks the thread-safe `MemoryCache` (`app/cache.py`). On a miss, it fetches `GET https://api.frankfurter.dev/v1/currencies` via `httpx.AsyncClient`, sorts all supported ISO codes alphabetically, and caches them in memory for **10 minutes (600 seconds)**.

2. **Live Currency Conversion (`GET /api/convert`)**
   - `FrankfurterService.convert()` validates that `amount` is a finite number strictly `> 0` and that `from` / `to` are valid supported currency codes.
   - `get_latest_rate()` checks the cache key `rate:<FROM>:<TO>`:
     - **Cache Hit (within 10 minutes):** Served directly from memory (`"cached": true`) without calling Frankfurter.
     - **Cache Miss:** Calls Frankfurter `/latest`, stores `{rate, date}` in `MemoryCache` for 600s, and returns `"cached": false`.
   - When `save=true` (default), `Database.record_conversion()` (`app/database.py`) automatically persists the conversion into SQLite `conversion_history` and prunes older rows so only the **last 20 conversions** are kept.

3. **Favourite Pairs Dashboard (`GET/POST/DELETE /api/favourites`)**
   - Saved pairs (`from_currency`, `to_currency`) are persisted in SQLite `favourite_pairs` with a `UNIQUE(from_currency, to_currency)` constraint (duplicates return HTTP `409`).
   - `GET /api/favourites` enriches all saved pairs concurrently (`asyncio.gather`) with their live or 10-minute cached rates.

4. **30-Day Rate History Chart (`GET /api/rates/history`)**
   - Clicking any favourite pair card, swapping currencies, or converting fetches the 30-day daily series from Frankfurter, computes `min`, `max`, `average`, `latest`, `change`, and `change_percent`, caches it for 10 minutes, and renders an interactive **Chart.js** area chart.

5. **Unique AI Integration: Gemini FX Copilot & Rate Timing Advisor (`app/services/gemini_advisor.py`)**
   - **Rate Timing & Volatility Advisor (`GET /api/ai/insights`):** Before prompting Gemini, Python deterministically computes 4 quantitative indicators from the 30-day Frankfurter time series (`percentile_in_range`, `vs_average_percent`, `daily_volatility_percent`, and `recent_momentum`). It passes those verified numbers to Google Gemini (`google-genai`) with **Structured JSON Output** (`response_mime_type="application/json"` + Pydantic `response_schema`) to generate a grounded `timing_signal` (`FAVORABLE`, `NEUTRAL`, or `WAIT_OR_SPLIT`), `volatility_label`, `key_drivers`, and an `action_tip` — then caches the result for **10 minutes** to protect LLM quota.
   - **Natural-Language FX Copilot (`POST /api/ai/ask`):** Uses a **2-stage grounded pipeline** — Stage 1 extracts structured intent and ISO currencies from plain English (e.g., *"Convert 25000 INR to EUR and GBP and compare with 30-day average"*); Stage 2 fetches live Frankfurter rates, 30-day stats, and SQLite favourites/history; Stage 3 synthesizes a concise answer strictly grounded in those verified numbers so the AI **never hallucinates exchange rates**.

6. **Friendly Error Handling (`app/exceptions.py`)**
   - Unknown currencies, zero/negative/non-numeric amounts (`400`), duplicate favourites (`409`), missing IDs (`404`), missing `GEMINI_API_KEY` (`503`), and upstream API timeouts/outages (`503`) all return clean JSON error envelopes (`{"success": false, "error": {"code": "...", "message": "..."}}`) — never a server crash.

---

## Features

- **Any-Amount Conversion**: Convert any positive amount between supported currencies with unit and inverse rates.
- **Dynamic Currency List**: All supported currencies loaded from the Frankfurter API.
- **Gemini AI Rate Timing Advisor**: Quantitative 30-day percentile/volatility metrics + Gemini structured JSON timing signals (`FAVORABLE` / `NEUTRAL` / `WAIT_OR_SPLIT`).
- **Gemini Natural-Language FX Copilot**: Multi-currency conversion & portfolio comparison grounded in live Frankfurter data + SQLite state.
- **Favourite Pairs (SQLite)**: Save, monitor live rates on cards, inspect 30-day Chart.js trends, and delete pairs.
- **Automatic Conversion History (SQLite)**: Automatically saves and displays the last 20 conversions with one-click reload.
- **10-Minute In-Memory Caching**: Thread-safe `MemoryCache` using `time.monotonic()` caches currencies, live rates, 30-day series, and AI responses.
- **Fully Responsive UI**: Adapts cleanly across desktop, tablet, and mobile viewports (stacked controls and card-style history rows below `640px`).
- **Interactive API Docs**: Every JSON endpoint documented at `/docs` and `/redoc`.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Backend Framework** | Python 3.13, FastAPI (`0.115.8`), Uvicorn (`0.34.0`) |
| **AI Integration** | Google Gemini API (`google-genai`, `gemini-3.5-flash-lite`, Structured JSON Outputs + automatic model fallback) |
| **HTTP Client** | HTTPX (`0.28.1`, async) |
| **Database** | SQLite3 (`rupeerates.db` via Python standard library `sqlite3`) |
| **Caching** | Custom thread-safe TTL `MemoryCache` (`600s` default) |
| **Frontend** | HTML5, responsive CSS3, vanilla JavaScript (`static/`) |
| **Charts** | Chart.js (`4.4.8`) |
| **External FX API** | [Frankfurter API](https://frankfurter.dev/) (`https://api.frankfurter.dev/v1`, no key) |
| **Testing** | Pytest (`8.3.4`) + FastAPI `TestClient` + `httpx.MockTransport` |

---

## Project Structure

```text
rupeerates/
├── app/
│   ├── __init__.py
│   ├── cache.py                 # Thread-safe 10-minute in-memory TTL cache
│   ├── config.py                # Env settings (.env support, DB path, Frankfurter & Gemini config)
│   ├── database.py              # SQLite schema & queries (favourites + last-20 history)
│   ├── exceptions.py            # Friendly JSON error handlers (400, 404, 409, 503, 500)
│   ├── main.py                  # FastAPI app factory, static mount, /docs setup
│   ├── schemas.py               # Pydantic v2 schemas for OpenAPI & Gemini outputs
│   ├── routes/
│   │   ├── ai.py                # GET /api/ai/insights, POST /api/ai/ask
│   │   ├── favourites.py        # GET/POST/DELETE /api/favourites
│   │   ├── health.py            # GET /api/health
│   │   ├── history.py           # GET/DELETE /api/history
│   │   └── rates.py             # GET /api/currencies, /convert, /rates/latest, /rates/history
│   └── services/
│       ├── frankfurter.py       # Async Frankfurter client, validation, stats & caching
│       └── gemini_advisor.py    # Grounded Gemini AI Timing Advisor & FX Copilot
├── docs/
│   └── how-it-works.svg         # Architecture & data-flow diagram
├── static/
│   ├── app.js                   # Dashboard, Chart.js, AI Copilot & API client
│   ├── index.html               # Responsive single-page dashboard
│   └── styles.css               # Responsive CSS (desktop, tablet, mobile)
├── tests/
│   └── test_api.py              # 10 automated pytest cases (FX, cache, SQLite, AI, docs)
├── .env.example
├── requirements.txt
├── run.py
├── sc1.png / sc2.png / sc3.png  # Live UI screenshots
└── README.md
```

---

## Getting Started

### Prerequisites

- **Python 3.11+** (tested on Python `3.13.5`)
- Optional for AI features: a free **Google Gemini API Key** from [Google AI Studio](https://aistudio.google.com/apikey) *(core FX conversion, charts, favourites, and history work without it)*

### Installation & Running Locally

```powershell
# 1. Clone the repository
git clone <your-repo-url> rupeerates
cd rupeerates

# 2. Create and activate a virtual environment
py -m venv .venv
.\.venv\Scripts\Activate.ps1

# 3. Install dependencies
pip install -r requirements.txt

# 4. (Optional) Configure Gemini AI key
copy .env.example .env
# Edit .env and set GEMINI_API_KEY=your_real_key

# 5. Start the server
python run.py
```

Open:
- **Dashboard UI:** `http://127.0.0.1:8000/`
- **Swagger API Docs:** `http://127.0.0.1:8000/docs`
- **ReDoc API Docs:** `http://127.0.0.1:8000/redoc`

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `RUPEERATES_DB_PATH` | `./rupeerates.db` | Path to the SQLite database file |
| `FRANKFURTER_BASE_URL` | `https://api.frankfurter.dev/v1` | Upstream Frankfurter API base URL |
| `CACHE_TTL_SECONDS` | `600` | In-memory cache TTL in seconds (10 minutes) |
| `REQUEST_TIMEOUT_SECONDS` | `8.0` | Timeout in seconds for upstream HTTP calls |
| `GEMINI_API_KEY` | `""` | Google Gemini API key (enables `/api/ai/*` endpoints) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Primary Gemini model ID used by `GeminiFXService` (auto-falls back on `404`/`503`) |

---

## API Reference

Every JSON endpoint is documented interactively at `/docs` and `/openapi.json`.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service status, SQLite connectivity, cache stats, and AI readiness |
| `GET` | `/api/currencies` | Supported currencies loaded from Frankfurter (10-min cached) |
| `GET` | `/api/convert` | Convert amount (`from`, `to`, `amount`, optional `save=true\|false`) |
| `GET` | `/api/rates/latest` | Latest exchange rate (`from`, `to`) without saving history |
| `GET` | `/api/rates/history` | Daily historical rates & stats (`from`, `to`, `days=30`) |
| `GET` | `/api/favourites` | List saved favourite pairs enriched with live/cached rates |
| `POST` | `/api/favourites` | Save a favourite pair (`{"from": "INR", "to": "USD"}`) |
| `DELETE` | `/api/favourites/{pair_id}` | Delete a saved favourite pair by ID |
| `GET` | `/api/history` | List the last 20 conversions (newest first) |
| `DELETE` | `/api/history` | Clear all conversion history |
| `GET` | `/api/ai/insights` | Gemini AI rate timing signal & 30-day volatility analysis (`from`, `to`, `amount`, `days`) |
| `POST` | `/api/ai/ask` | Natural-language AI FX Copilot (`{"question": "..."}`) grounded in live data & SQLite |

---

## Running Tests

Run the automated `pytest` suite (uses `httpx.MockTransport`, temporary SQLite databases, and mocked Gemini responses for fast, deterministic offline runs):

```powershell
.\.venv\Scripts\pytest.exe -v
```

Test coverage in `tests/test_api.py` (10 tests):
- Currency list loading and 10-minute in-memory caching
- Conversion accuracy and 10-minute rate caching (repeat calls skip upstream API)
- Automatic conversion history retention capped at the last 20 entries
- SQLite favourite pairs CRUD (create, `409` duplicate guard, live-rate list, delete, `404` guard)
- 30-day historical time series and summary stats
- Friendly JSON errors for unknown currencies, zero/negative/non-numeric amounts, and upstream outages
- OpenAPI `/docs` and `/openapi.json` coverage for all endpoints
- Gemini AI Rate Timing Advisor metrics, structured output, and 10-minute caching
- Gemini AI FX Copilot 2-stage intent extraction + live Frankfurter & SQLite grounding
- Graceful `503 AI_NOT_CONFIGURED` handling when `GEMINI_API_KEY` is unset

---

## Resume & Interview Guide

### Resume-Ready Project Bullet Points

Copy and adapt these bullets for your resume under **Projects**:

> **RupeeRates — AI-Powered Currency Converter & Rate Tracker** *(Python, FastAPI, SQLite, Google Gemini API, Chart.js)*
> - Built a full-stack currency analytics web application integrating the Frankfurter ECB reference rate API, SQLite persistence, and an interactive responsive Chart.js 30-day trend dashboard with full OpenAPI (`/docs`) documentation.
> - Engineered a **Gemini AI FX Copilot & Rate Timing Advisor** (`google-genai`) using deterministic Python feature extraction (30-day percentile, daily volatility, and momentum) and **Pydantic-enforced Structured JSON Outputs** to prevent LLM numerical hallucinations.
> - Implemented a **two-stage grounded AI query pipeline** (`POST /api/ai/ask`) that extracts structured FX intent via Gemini, fetches live multi-currency conversions and SQLite user favourites/history, and synthesizes verified natural-language insights.
> - Reduced redundant external FX and LLM API calls by designing a **thread-safe 10-minute TTL in-memory cache** (`time.monotonic()`) with hit/miss telemetry and resilient HTTP `400`/`409`/`503` error handling.

### Technical Interview Talking Points

1. **"How do you stop the LLM from hallucinating exchange rates?"**
   - *Answer:* We never ask Gemini to recall exchange rates from training weights. Python computes deterministic metrics (`percentile_in_range`, `vs_average_percent`, standard deviation of daily returns for `daily_volatility_percent`, and 3-day `recent_momentum`) from live Frankfurter API data, passes only verified JSON context to Gemini, and constrains outputs via Pydantic `response_schema`.
2. **"How does the natural-language Copilot (`POST /api/ai/ask`) work under the hood?"**
   - *Answer:* It uses a 3-stage pipeline: (1) Gemini extracts structured intent (`convert`, `compare_favourites`, `history_summary`, `general_fx`), source currency, target currencies, and amount; (2) FastAPI executes real conversions and queries SQLite `favourite_pairs` + `conversion_history`; (3) Gemini synthesizes the final response strictly from those live results.
3. **"Why use `time.monotonic()` in `MemoryCache` instead of `time.time()`?"**
   - *Answer:* `time.time()` depends on the system wall clock and can jump backward/forward on NTP syncs. `time.monotonic()` guarantees strictly non-decreasing elapsed-time measurement for the 600-second TTL, protected by `threading.Lock` for concurrency safety.
4. **"What happens if `GEMINI_API_KEY` is missing or the Frankfurter/Gemini API goes down?"**
   - *Answer:* Core FX features degrade gracefully without crashing: centralized FastAPI exception handlers catch timeouts, HTTP errors, and missing keys, returning structured `503` JSON errors (`UPSTREAM_API_UNAVAILABLE`, `AI_NOT_CONFIGURED`, `AI_RATE_LIMITED`) while keeping SQLite favourites, history, and cached rates operational.

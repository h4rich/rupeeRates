# RupeeRates

**RupeeRates** is a responsive currency converter and exchange-rate tracker built with **Python (FastAPI)**, **SQLite**, **Chart.js**, and the free **[Frankfurter API](https://frankfurter.dev/)** (no API key required).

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

1. **Supported Currencies (`/api/currencies`)**
   - On page load, the frontend (`static/app.js`) requests `/api/currencies`.
   - `FrankfurterService.get_currencies()` (`app/services/frankfurter.py`) checks the in-memory cache (`app/cache.py`). On a miss, it fetches `GET https://api.frankfurter.dev/v1/currencies` via `httpx.AsyncClient`, sorts the currency codes alphabetically, and stores the list in memory for **10 minutes (600 seconds)**.

2. **Live Currency Conversion (`/api/convert`)**
   - When you convert an amount (for example, `1000 INR to USD`), `FrankfurterService.convert()` validates that:
     - `amount` is a finite number strictly greater than `0` (zero, negative, or non-numeric inputs return a friendly `400` JSON error).
     - Both `from` and `to` are valid 3-letter currency codes present in the supported currency list (unknown codes return a friendly `400` JSON error).
   - If `from == to`, the rate is returned immediately as `1.0` without an upstream call.
   - Otherwise, `get_latest_rate()` checks the cache key `rate:<FROM>:<TO>`:
     - **Cache Hit (within 10 minutes):** Returns the stored rate immediately from RAM with `"cached": true` — no external API call is made.
     - **Cache Miss:** Calls `GET https://api.frankfurter.dev/v1/latest?base=<FROM>&symbols=<TO>`, stores `{rate, date}` in `MemoryCache` with a 600-second TTL, and returns `"cached": false`.
   - Unless `save=false` is passed, `Database.record_conversion()` (`app/database.py`) automatically inserts the conversion into SQLite (`conversion_history`) and prunes older rows so only the **last 20 conversions** are retained.

3. **Favourite Pairs Dashboard (`/api/favourites`)**
   - Saved pairs (`from_currency`, `to_currency`) are stored in the SQLite `favourite_pairs` table with a `UNIQUE(from_currency, to_currency)` constraint (duplicate pairs return HTTP `409`).
   - Listing favourites (`GET /api/favourites`) fetches all saved pairs and enriches each card concurrently (`asyncio.gather`) with its live or 10-minute cached rate. If Frankfurter is temporarily unreachable, the card still renders with a `rate_error` message instead of crashing.

4. **30-Day Rate History Chart (`/api/rates/history`)**
   - Clicking any favourite pair card, swapping currencies, or running a conversion requests `/api/rates/history?from=<FROM>&to=<TO>&days=30`.
   - The backend fetches the daily time series from Frankfurter (`/{start_date}..{end_date}`), computes `min`, `max`, `average`, `latest`, `change`, and `change_percent`, caches the result for 10 minutes, and renders an interactive **Chart.js** area line chart in the UI.

5. **Friendly Error Handling (`app/exceptions.py`)**
   - Custom `AppError` handlers, FastAPI `RequestValidationError` overrides, HTTP `404` handlers, and a catch-all exception handler guarantee every error returns a consistent JSON envelope (`{"success": false, "error": {"code": "...", "message": "..."}}`) — never an unhandled crash or raw traceback.

---

## Features

- **Any-Amount Conversion**: Convert any positive amount between supported currencies (e.g., `1000 INR` → `USD`) with unit and inverse rates.
- **Dynamic Currency List**: All supported currencies loaded directly from the Frankfurter API.
- **Favourite Pairs (SQLite)**: Save, view live rates on dashboard cards, inspect 30-day trends, and delete pairs.
- **Automatic Conversion History (SQLite)**: Automatically records and displays the last 20 conversions, with one-click reload and clear support.
- **30-Day Chart.js Trend Graph**: Interactive chart with `30D Low`, `30D High`, `30D Avg`, `Latest`, and `% change`.
- **10-Minute In-Memory Caching**: Thread-safe `MemoryCache` using `time.monotonic()` prevents duplicate upstream calls within 10 minutes.
- **Friendly Errors**: Clear messages for unknown currencies, zero/negative/non-numeric amounts, duplicate pairs, and Frankfurter API outages or timeouts.
- **Fully Responsive UI**: Adapts smoothly from desktop two-column layouts down to tablets and mobile phones (including stacked swap controls and card-style conversion history rows on screens `<= 640px`).
- **Documented OpenAPI / Swagger UI**: Every JSON endpoint is documented and testable at `/docs` and `/redoc`.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Backend Framework** | Python 3.13, FastAPI (`0.115.8`), Uvicorn (`0.34.0`) |
| **HTTP Client** | HTTPX (`0.28.1`, async) |
| **Database** | SQLite3 (`rupeerates.db` via Python standard library `sqlite3`) |
| **Caching** | Custom thread-safe TTL `MemoryCache` (default `600s`) |
| **Frontend** | HTML5, responsive CSS3, vanilla JavaScript (`static/`) |
| **Charts** | Chart.js (`4.4.8`) |
| **External API** | [Frankfurter API](https://frankfurter.dev/) (`https://api.frankfurter.dev/v1`, no key) |
| **Testing** | Pytest (`8.3.4`) + FastAPI `TestClient` + `httpx.MockTransport` |

---

## Project Structure

```text
rupeerates/
├── app/
│   ├── __init__.py
│   ├── cache.py                 # Thread-safe 10-minute in-memory TTL cache
│   ├── config.py                # Environment settings (DB path, API URL, TTL, timeout)
│   ├── database.py              # SQLite schema & queries (favourites + last-20 history)
│   ├── exceptions.py            # Friendly JSON error handlers (400, 404, 409, 503, 500)
│   ├── main.py                  # FastAPI app factory, static file mount, /docs setup
│   ├── schemas.py               # Pydantic v2 request/response schemas for OpenAPI
│   ├── routes/
│   │   ├── favourites.py        # GET/POST/DELETE /api/favourites
│   │   ├── health.py            # GET /api/health
│   │   ├── history.py           # GET/DELETE /api/history
│   │   └── rates.py             # GET /api/currencies, /convert, /rates/latest, /rates/history
│   └── services/
│       └── frankfurter.py       # Async Frankfurter client, validation, stats & caching
├── docs/
│   └── how-it-works.svg         # Architecture & data-flow diagram
├── static/
│   ├── app.js                   # Dashboard UI logic, Chart.js rendering, API client
│   ├── index.html               # Main dashboard page
│   └── styles.css               # Responsive styles (desktop, tablet, mobile)
├── tests/
│   └── test_api.py              # Automated pytest suite
├── requirements.txt
├── run.py                       # Local development server entrypoint
├── sc1.png                      # Screenshot: Dashboard & 30-day Chart.js trend
├── sc2.png                      # Screenshot: Currency list & 10-minute cache badge
├── sc3.png                      # Screenshot: Recent conversions history
└── README.md
```

---

## Getting Started

### Prerequisites

- **Python 3.11+** (tested on Python `3.13.5`)
- Internet access for live Frankfurter API calls and the Chart.js CDN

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

# 4. Start the server
python run.py
```

On macOS / Linux:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python run.py
```

Once running, open:
- **Dashboard UI:** `http://127.0.0.1:8000/`
- **Swagger API Docs:** `http://127.0.0.1:8000/docs`
- **ReDoc API Docs:** `http://127.0.0.1:8000/redoc`

### Environment Variables (Optional)

Configured in `app/config.py`:

| Variable | Default | Description |
| --- | --- | --- |
| `RUPEERATES_DB_PATH` | `./rupeerates.db` | Path to the SQLite database file |
| `FRANKFURTER_BASE_URL` | `https://api.frankfurter.dev/v1` | Upstream Frankfurter API base URL |
| `CACHE_TTL_SECONDS` | `600` | In-memory cache TTL in seconds (10 minutes) |
| `REQUEST_TIMEOUT_SECONDS` | `8.0` | Timeout in seconds for upstream HTTP calls |

---

## API Reference

Every JSON endpoint is documented interactively at `/docs` and `/openapi.json`.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service status, SQLite connectivity, and cache hit/miss stats |
| `GET` | `/api/currencies` | Supported currencies loaded from Frankfurter (10-min cached) |
| `GET` | `/api/convert` | Convert amount (`from`, `to`, `amount`, optional `save=true\|false`) |
| `GET` | `/api/rates/latest` | Latest exchange rate for a pair (`from`, `to`) without saving history |
| `GET` | `/api/rates/history` | Daily historical rates & stats (`from`, `to`, `days=30`) |
| `GET` | `/api/favourites` | List saved favourite pairs enriched with live/cached rates |
| `POST` | `/api/favourites` | Save a favourite pair (`{"from": "INR", "to": "USD"}`) |
| `DELETE` | `/api/favourites/{pair_id}` | Delete a saved favourite pair by ID |
| `GET` | `/api/history` | List the last 20 conversions (newest first) |
| `DELETE` | `/api/history` | Clear all conversion history |

### Example Responses

**Success (`GET /api/convert?from=INR&to=USD&amount=1000`):**

```json
{
  "success": true,
  "data": {
    "from": "INR",
    "to": "USD",
    "amount": 1000.0,
    "rate": 0.010755,
    "converted_amount": 10.755,
    "date": "2026-12-04",
    "cached": false,
    "cache_expires_at": "2026-12-07T14:56:00+00:00",
    "history_id": 1
  }
}
```

**Friendly Error (`GET /api/convert?from=INR&to=XYZ&amount=100`):**

```json
{
  "success": false,
  "error": {
    "code": "UNKNOWN_CURRENCY",
    "message": "Unknown target currency \"XYZ\". Check /api/currencies for all supported codes.",
    "details": null
  }
}
```

---

## Running Tests

Run the automated `pytest` suite (uses `httpx.MockTransport` and temporary SQLite databases so tests run fast and offline):

```powershell
.\.venv\Scripts\pytest.exe -v
```

Covered test cases in `tests/test_api.py`:
- Currency list loading and 10-minute in-memory caching
- Conversion math and 10-minute rate caching (second request avoids upstream call)
- Automatic conversion history retention capped at the last 20 records
- SQLite favourite pairs CRUD (create, duplicate `409` guard, list with live rate, delete, missing `404` guard)
- 30-day historical rate series and summary statistics
- Friendly error responses for unknown currencies, zero/negative/non-numeric amounts, and simulated upstream API outages
- Verification that `/docs` and `/openapi.json` document all JSON endpoints

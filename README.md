# Treasury Intelligence Agent

A LangGraph-powered AI agent with a React chat frontend that lets treasury team
members at a hedge fund ask natural-language questions about **P&L, liquidity,
cash forecasts, and positions**.

It runs on mock data today. The architecture is deliberately built so that
swapping mock data for real REST APIs and SQL Server queries requires changes to
**exactly one file** — `backend/data_layer.py`. The agent, the streaming server,
and the frontend never change.

---

## Architecture

```
┌──────────────┐   SSE over HTTP   ┌───────────────────────────────────────────┐
│   React UI   │ ◄───────────────► │                FastAPI                      │
│  (App.jsx)   │   POST /chat      │              (server.py)                    │
│              │   POST /reset     │   • streams tokens + tool calls as SSE      │
│  Vite proxy  │   GET  /health    │   • in-memory sessions {session_id: msgs}   │
│   :5173      │   GET  /tools     │                  :8000                      │
└──────────────┘                   └───────────────────┬─────────────────────────┘
                                                        │
                                          ┌─────────────▼──────────────┐
                                          │     LangGraph ReAct agent   │
                                          │         (agent.py)          │
                                          │   agent ⇄ tools loop        │
                                          └─────────────┬──────────────┘
                                                        │ 4 @tool functions
                            ┌───────────────────────────┼───────────────────────────┐
                            │                           │                           │
                  get_pnl_summary        get_liquidity_position / get_cash_forecast / run_sql_query
                            │                           │                           │
                            └───────────────────────────▼───────────────────────────┘
                                          ┌──────────────────────────────┐
                                          │        data_layer.py         │  ◄── THE ONLY SEAM
                                          │  MOCK today → real tomorrow  │
                                          │  pyodbc (SQL) + httpx (REST) │
                                          └──────────────────────────────┘
```

**Why this matters:** the four tool signatures and their return shapes form a
fixed contract. As long as `data_layer.py` keeps returning those shapes, you can
point it at SQL Server, internal REST APIs, a data warehouse — anything — without
touching the agent or UI.

---

## Prerequisites

| Tool       | Version | Notes                                |
|------------|---------|--------------------------------------|
| Python     | 3.11+   | Backend (tested on 3.11–3.14)        |
| Node.js    | 18+     | Frontend (Vite 5)                    |
| Anthropic API key | —  | https://console.anthropic.com        |

---

## Quick Start

### 1. Backend

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt

# Create your env file from the template and add your key
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
# then edit .env → ANTHROPIC_API_KEY=sk-ant-...

python server.py
```

The server starts on **http://localhost:8000**. Verify it:

```bash
curl http://localhost:8000/health      # → {"status":"ok"}
curl http://localhost:8000/tools       # → list of the 4 tools
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173**. The Vite dev server proxies `/chat`, `/reset`,
`/health`, and `/tools` to the backend on `:8000`, so there are no hardcoded
URLs and no CORS issues in development.

> Click **Daily P&L** in the sidebar — you should see a tool-call badge appear,
> then the streamed response. Click **Risk Check** — it fires both
> `get_liquidity_position` and `run_sql_query`, showing two badges.

---

## Example Queries → Tools Invoked

| Sidebar button | Natural-language query | Tools invoked |
|----------------|------------------------|---------------|
| Daily P&L      | "What is today's P&L across all desks?" | `get_pnl_summary` |
| Liquidity      | "Show me the current liquidity position and any alerts." | `get_liquidity_position` |
| Cash Forecast  | "Give me the 7-day cash forecast." | `get_cash_forecast` |
| Top Holdings   | "What are our top positions by market value?" | `run_sql_query (top_positions)` |
| Best Desk      | "Which trading desk has the best YTD performance?" | `get_pnl_summary` |
| Risk Check     | "Any liquidity alerts or risks I should know about? Also show upcoming redemptions." | `get_liquidity_position` + `run_sql_query (redemption_schedule)` |

The agent decides which tools to call. Broad questions ("give me a full treasury
snapshot") will fan out across several tools in a single turn.

---

## Connecting Real Data

**Only `backend/data_layer.py` changes.** Keep each function's signature and
return shape identical — the agent's tool descriptions tell Claude how to call
them, and the frontend renders whatever comes back.

### The data contract (must be preserved)

```python
get_pnl_data(desk: str) -> dict
    { "daily_pnl": float, "mtd_pnl": float, "ytd_pnl": float,
      "by_desk": { name: {"daily_pnl","mtd_pnl","ytd_pnl"} },
      "recent_history": [ {"date": "YYYY-MM-DD", "total_pnl": float} ] }

get_liquidity_data() -> dict
    { "positions": {...}, "total_liquid_assets_usd": float,
      "credit_facility_available": float,
      "alerts": [ {"level": "warning"|"info", "message": str} ] }

get_cash_forecast_data(days: int) -> list
    [ {"date": "YYYY-MM-DD", "projected_cash": float, "inflows": float, "outflows": float} ]

run_named_query(query_type: str) -> dict
    { "query_type": str, "rows": list[dict], "row_count": int }
```

### SQL Server via pyodbc (`get_pnl_data`, `run_named_query`)

```python
import os, pyodbc

def _conn():
    return pyodbc.connect(
        "DRIVER={ODBC Driver 18 for SQL Server};"
        f"SERVER={os.environ['SQL_SERVER']};"
        f"DATABASE={os.environ['SQL_DATABASE']};"
        "Trusted_Connection=yes;"   # or UID=...;PWD=...
        "Encrypt=yes;TrustServerCertificate=yes;"
    )

def get_pnl_data(desk: str = "all") -> dict:
    with _conn() as cn:
        cur = cn.cursor()
        cur.execute("SELECT desk, daily_pnl, mtd_pnl, ytd_pnl FROM vw_PNL_Summary")
        by_desk = {
            r.desk: {"daily_pnl": float(r.daily_pnl),
                     "mtd_pnl":   float(r.mtd_pnl),
                     "ytd_pnl":   float(r.ytd_pnl)}
            for r in cur.fetchall()
        }
        cur.execute("SELECT TOP 5 [date], total_pnl FROM vw_PNL_Daily ORDER BY [date]")
        history = [{"date": r.date.isoformat(), "total_pnl": float(r.total_pnl)} for r in cur.fetchall()]

    if desk != "all" and desk not in by_desk:
        return {"error": f"Desk '{desk}' not found. Available: {list(by_desk)}"}
    subset = {desk: by_desk[desk]} if desk != "all" else by_desk
    return {
        "daily_pnl": sum(v["daily_pnl"] for v in subset.values()),
        "mtd_pnl":   sum(v["mtd_pnl"]   for v in subset.values()),
        "ytd_pnl":   sum(v["ytd_pnl"]   for v in subset.values()),
        "by_desk": subset,
        "recent_history": history,
    }

def run_named_query(query_type: str) -> dict:
    QUERIES = {
        "top_positions":       "EXEC sp_GetTopPositions",
        "redemption_schedule": "EXEC sp_GetRedemptionSchedule",
    }
    if query_type not in QUERIES:
        return {"error": f"Unknown query: {query_type}", "query_type": query_type, "rows": [], "row_count": 0}
    with _conn() as cn:
        cur = cn.cursor()
        cur.execute(QUERIES[query_type])
        cols = [c[0] for c in cur.description]
        rows = [dict(zip(cols, row)) for row in cur.fetchall()]
    return {"query_type": query_type, "rows": rows, "row_count": len(rows)}
```

Add `pyodbc>=5.1` to `requirements.txt`.

### REST APIs via httpx (`get_liquidity_data`, `get_cash_forecast_data`)

```python
import os, httpx

_BASE = os.environ["TREASURY_API_BASE"]
_AUTH = {"Authorization": f"Bearer {os.environ['TREASURY_API_TOKEN']}"}

def get_liquidity_data() -> dict:
    r = httpx.get(f"{_BASE}/liquidity", headers=_AUTH, timeout=10)
    r.raise_for_status()
    d = r.json()
    pos = d["positions"]                       # map your API's field names → contract shape
    return {
        "positions": pos,
        "total_liquid_assets_usd": pos["cash_usd"] + pos["t_bills"] + pos["money_market"],
        "credit_facility_available": pos["credit_facility_limit"] - pos["credit_facility_used"],
        "alerts": d.get("alerts", []),
    }

def get_cash_forecast_data(days: int = 7) -> list:
    days = min(max(days, 1), 7)
    r = httpx.get(f"{_BASE}/cash-forecast", params={"days": days}, headers=_AUTH, timeout=10)
    r.raise_for_status()
    return r.json()["forecast"]                # must match the row shape in the contract
```

Add `httpx>=0.27` to `requirements.txt`.

---

## Production Notes

- **Sessions → Redis.** `server.py` keeps `sessions` in a process-local dict —
  fine for a demo, lost on restart and not shared across workers. Back it with
  Redis (key = `session_id`, value = serialized message history) before scaling
  past one process.
- **Auth on FastAPI.** Add an API-key or OAuth dependency to the `/chat` and
  `/reset` routes, and lock `allow_origins` down from `"*"` to your real
  frontend origin(s).
- **Docker Compose.** Containerize backend + frontend (+ Redis) so the whole
  stack comes up with one command. Build the frontend (`npm run build`) and serve
  the static bundle behind nginx, pointing `/chat` etc. at the backend service.
- **LangSmith tracing.** Set `LANGCHAIN_TRACING_V2=true` and `LANGCHAIN_API_KEY`
  to capture every agent step, tool call, and token for debugging and eval.
- **Secrets.** Never commit `.env`. Use your platform's secret manager for
  `ANTHROPIC_API_KEY`, SQL credentials, and REST tokens in production.

---

## Project Layout

```
treasury-agent/
├── backend/
│   ├── agent.py          # LangGraph ReAct agent + 4 tool definitions
│   ├── data_layer.py     # THE ONLY FILE that touches data — mock today, real tomorrow
│   ├── server.py         # FastAPI + SSE streaming server
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── App.jsx       # Full chat UI
│   │   ├── main.jsx      # React entry point
│   │   └── index.css     # Global styles + CSS variables
│   ├── package.json
│   ├── vite.config.js    # Dev proxy → :8000
│   └── index.html
└── README.md
```

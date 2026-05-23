"""
data_layer.py — The ONLY file that touches external data sources.

MOCK MODE (default): returns realistic in-memory data for demo.
REAL MODE: replace each function body with real pyodbc / httpx calls.
           The function signatures and return shapes must stay the same.

Data contract (do not change these shapes — agent tools depend on them):

get_pnl_data(desk: str) -> dict
    {
      "daily_pnl": float,
      "mtd_pnl": float,
      "ytd_pnl": float,
      "by_desk": { desk_name: { "daily_pnl": float, "mtd_pnl": float, "ytd_pnl": float } },
      "recent_history": [ { "date": "YYYY-MM-DD", "total_pnl": float } ]   # last 5 days
    }

get_liquidity_data() -> dict
    {
      "positions": {
          "cash_usd": float, "cash_eur": float, "cash_gbp": float,
          "t_bills": float, "money_market": float, "repo_available": float,
          "credit_facility_used": float, "credit_facility_limit": float,
          "margin_posted": float, "margin_excess": float
      },
      "total_liquid_assets_usd": float,
      "credit_facility_available": float,
      "alerts": [ { "level": "warning"|"info", "message": str } ]
    }

get_cash_forecast_data(days: int) -> list
    [ { "date": "YYYY-MM-DD", "projected_cash": float, "inflows": float, "outflows": float } ]
    # length == days

run_named_query(query_type: str) -> dict
    {
      "query_type": str,
      "rows": list[dict],
      "row_count": int,
      "error": str    # only present if query_type unknown
    }
    # supported query_types: "top_positions", "redemption_schedule"
    # top_positions rows: { fund, cusip, description, mv, weight_pct }
    # redemption_schedule rows: { fund, investor, amount, settlement_date }
"""

from datetime import date, timedelta
import random

# ─── MOCK IMPLEMENTATIONS ─────────────────────────────────────────────────────
# Replace these with real implementations when connecting to live data.
# The return shapes above are the contract — do not change them.

_PNL_BY_DESK = {
    "Global Macro":      {"mtd_pnl": 4_250_000,  "ytd_pnl": 18_700_000, "daily_pnl": 312_000},
    "Fixed Income Arb":  {"mtd_pnl": -820_000,   "ytd_pnl": 6_400_000,  "daily_pnl": -45_000},
    "Credit":            {"mtd_pnl": 1_100_000,  "ytd_pnl": 9_200_000,  "daily_pnl": 87_000},
    "Equity Long/Short": {"mtd_pnl": 2_890_000,  "ytd_pnl": 14_100_000, "daily_pnl": 210_000},
    "Commodities":       {"mtd_pnl": 540_000,    "ytd_pnl": 2_300_000,  "daily_pnl": -12_000},
}

_PNL_HISTORY = [
    {"date": (date.today() - timedelta(days=i)).isoformat(),
     "total_pnl": round(random.uniform(-500_000, 900_000), 0)}
    for i in range(30, 0, -1)
]

_LIQUIDITY_POSITIONS = {
    "cash_usd": 142_500_000,
    "cash_eur": 38_200_000,
    "cash_gbp": 12_900_000,
    "t_bills": 95_000_000,
    "money_market": 55_000_000,
    "repo_available": 200_000_000,
    "credit_facility_used": 40_000_000,
    "credit_facility_limit": 300_000_000,
    "margin_posted": 28_000_000,
    "margin_excess": 12_000_000,
}

_LIQUIDITY_ALERTS = [
    {"level": "warning", "message": "EUR cash below 40M threshold — current: €38.2M"},
    {"level": "info",    "message": "Credit facility at 13% utilization"},
    {"level": "info",    "message": "T-bill ladder matures $15M on Friday"},
]

_SQL_RESULTS = {
    "top_positions": [
        {"fund": "Fund A", "cusip": "912796XV7",    "description": "US T-Bill 3M",       "mv": 45_000_000, "weight_pct": 12.4},
        {"fund": "Fund A", "cusip": "US0378331005", "description": "AAPL Equity",         "mv": 28_200_000, "weight_pct": 7.8},
        {"fund": "Fund B", "cusip": "US38141GXZ2",  "description": "GS Corp Bond 2028",   "mv": 22_500_000, "weight_pct": 6.2},
        {"fund": "Fund A", "cusip": "US4592001014", "description": "IBM Equity",          "mv": 18_000_000, "weight_pct": 5.0},
        {"fund": "Fund B", "cusip": "US5949181045", "description": "MSFT Equity",         "mv": 15_000_000, "weight_pct": 4.1},
    ],
    "redemption_schedule": [
        {"fund": "Fund A", "investor": "Pension Fund X", "amount": 5_000_000,  "settlement_date": (date.today() + timedelta(days=3)).isoformat()},
        {"fund": "Fund B", "investor": "Endowment Y",    "amount": 12_000_000, "settlement_date": (date.today() + timedelta(days=7)).isoformat()},
        {"fund": "Fund A", "investor": "SWF Z",          "amount": 3_500_000,  "settlement_date": (date.today() + timedelta(days=10)).isoformat()},
    ],
}


def get_pnl_data(desk: str = "all") -> dict:
    """
    MOCK: returns in-memory P&L.
    REAL: replace with pyodbc query to SQL Server view vw_PNL_Summary.
    Example real implementation:
        cursor.execute("SELECT desk, daily_pnl, mtd_pnl, ytd_pnl FROM vw_PNL_Summary")
        rows = cursor.fetchall()
        by_desk = {r.desk: {"daily_pnl": r.daily_pnl, ...} for r in rows}
    """
    by_desk = _PNL_BY_DESK
    if desk != "all" and desk not in by_desk:
        return {"error": f"Desk '{desk}' not found. Available: {list(by_desk.keys())}"}

    subset = {desk: by_desk[desk]} if desk != "all" else by_desk
    return {
        "daily_pnl": sum(v["daily_pnl"] for v in subset.values()),
        "mtd_pnl":   sum(v["mtd_pnl"]   for v in subset.values()),
        "ytd_pnl":   sum(v["ytd_pnl"]   for v in subset.values()),
        "by_desk": subset,
        "recent_history": _PNL_HISTORY[-5:],
    }


def get_liquidity_data() -> dict:
    """
    MOCK: returns in-memory liquidity snapshot.
    REAL: replace with httpx GET to your treasury liquidity REST API.
    Example real implementation:
        r = httpx.get("https://treasury-api.internal/liquidity", headers=auth_headers)
        data = r.json()
        # map your API's field names to the contract shape above
    """
    pos = _LIQUIDITY_POSITIONS
    return {
        "positions": pos,
        "total_liquid_assets_usd": pos["cash_usd"] + pos["t_bills"] + pos["money_market"],
        "credit_facility_available": pos["credit_facility_limit"] - pos["credit_facility_used"],
        "alerts": _LIQUIDITY_ALERTS,
    }


def get_cash_forecast_data(days: int = 7) -> list:
    """
    MOCK: generates random forward-looking cash flow.
    REAL: replace with httpx GET to your cash forecasting API.
    Example real implementation:
        r = httpx.get(f"https://treasury-api.internal/cash-forecast?days={days}")
        return r.json()["forecast"]   # must match row shape above
    """
    days = min(max(days, 1), 7)
    base = _LIQUIDITY_POSITIONS["cash_usd"]
    rows = []
    for i in range(1, days + 1):
        d = date.today() + timedelta(days=i)
        inflow  = random.randint(1_000_000, 8_000_000)
        outflow = random.randint(500_000, 5_000_000)
        base = base + inflow - outflow
        rows.append({
            "date": d.isoformat(),
            "projected_cash": round(base, 0),
            "inflows": inflow,
            "outflows": outflow,
        })
    return rows


def run_named_query(query_type: str) -> dict:
    """
    MOCK: returns in-memory SQL result sets.
    REAL: replace with pyodbc stored procedure or view calls.
    Example real implementation:
        QUERIES = {
            "top_positions":      "EXEC sp_GetTopPositions",
            "redemption_schedule": "EXEC sp_GetRedemptionSchedule",
        }
        if query_type not in QUERIES:
            return {"error": f"Unknown query: {query_type}", "query_type": query_type, "rows": [], "row_count": 0}
        cursor.execute(QUERIES[query_type])
        rows = [dict(zip([c[0] for c in cursor.description], row)) for row in cursor.fetchall()]
        return {"query_type": query_type, "rows": rows, "row_count": len(rows)}
    """
    rows = _SQL_RESULTS.get(query_type)
    if rows is None:
        return {
            "error": f"Unknown query type '{query_type}'.",
            "available": list(_SQL_RESULTS.keys()),
            "query_type": query_type,
            "rows": [],
            "row_count": 0,
        }
    return {"query_type": query_type, "rows": rows, "row_count": len(rows)}

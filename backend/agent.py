"""
agent.py — LangGraph ReAct agent.
DO NOT MODIFY when switching to real data — only data_layer.py changes.
"""

import json
from typing import Annotated, TypedDict
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import ToolMessage, SystemMessage
from langchain_core.tools import tool
from data_layer import get_pnl_data, get_liquidity_data, get_cash_forecast_data, run_named_query


@tool
def get_pnl_summary(desk: str = "all") -> str:
    """
    Get P&L for a trading desk or all desks combined.
    Args:
        desk: 'Global Macro', 'Fixed Income Arb', 'Credit', 'Equity Long/Short',
              'Commodities', or 'all' for firm-wide total.
    Returns daily, MTD, YTD P&L and a 5-day history.
    """
    return json.dumps(get_pnl_data(desk), indent=2)


@tool
def get_liquidity_position() -> str:
    """
    Get the firm-wide liquidity snapshot: USD/EUR/GBP cash, T-bills, money market,
    repo capacity, credit facility utilization, margin posted/excess, and any alerts.
    """
    return json.dumps(get_liquidity_data(), indent=2)


@tool
def get_cash_forecast(days: int = 7) -> str:
    """
    Get projected daily cash positions for the next N business days (max 7).
    Shows expected inflows, outflows, and end-of-day cash balance per day.
    Args:
        days: Number of forward days (1–7). Default 7.
    """
    return json.dumps({"forecast_days": days, "daily_forecast": get_cash_forecast_data(days)}, indent=2)


@tool
def run_sql_query(query_type: str) -> str:
    """
    Run a predefined SQL Server query.
    Args:
        query_type:
            'top_positions'      — Top holdings by market value across all funds
            'redemption_schedule' — Upcoming investor redemptions with settlement dates
    """
    return json.dumps(run_named_query(query_type), indent=2)


class AgentState(TypedDict):
    messages: Annotated[list, add_messages]


tools = [get_pnl_summary, get_liquidity_position, get_cash_forecast, run_sql_query]
tools_by_name = {t.name: t for t in tools}

# Current Sonnet alias. Swap freely — the agent graph and tools are model-agnostic.
llm = ChatAnthropic(model="claude-sonnet-4-20250514", max_tokens=2048)
llm_with_tools = llm.bind_tools(tools)

SYSTEM_PROMPT = SystemMessage(content="""You are a Treasury Intelligence Agent for a hedge fund.
You have access to real-time P&L data, liquidity positions, cash forecasts, and position data via SQL queries.

Guidelines:
- Always format numbers with currency symbols and commas (e.g. $4,250,000)
- Proactively surface alerts and risks, even if not explicitly asked
- For broad questions, call multiple tools to give a complete picture
- Be concise and precise — the audience is treasury professionals
- Negative P&L should be clearly flagged
- When comparing desks, always rank them
""")


def call_model(state: AgentState):
    response = llm_with_tools.invoke([SYSTEM_PROMPT] + state["messages"])
    return {"messages": [response]}


def call_tools(state: AgentState):
    last = state["messages"][-1]
    results = []
    for tc in last.tool_calls:
        result = tools_by_name[tc["name"]].invoke(tc["args"])
        results.append(ToolMessage(content=result, tool_call_id=tc["id"]))
    return {"messages": results}


def should_continue(state: AgentState):
    last = state["messages"][-1]
    if hasattr(last, "tool_calls") and last.tool_calls:
        return "tools"
    return END


def build_agent():
    g = StateGraph(AgentState)
    g.add_node("agent", call_model)
    g.add_node("tools", call_tools)
    g.set_entry_point("agent")
    g.add_conditional_edges("agent", should_continue, {"tools": "tools", END: END})
    g.add_edge("tools", "agent")
    return g.compile()


agent = build_agent()

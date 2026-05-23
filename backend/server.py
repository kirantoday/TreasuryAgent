import os, asyncio, json
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from langchain_core.messages import HumanMessage, AIMessage
from dotenv import load_dotenv

load_dotenv()

from agent import agent

app = FastAPI(title="Treasury Intelligence Agent")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

sessions: dict[str, list] = {}

# ── Models MUST be defined before the routes that use them ──
class ChatRequest(BaseModel):
    session_id: str
    message: str

class ResetRequest(BaseModel):
    session_id: str


@app.post("/chat")
async def chat(req: ChatRequest):
    history = sessions.get(req.session_id, [])
    history.append(HumanMessage(content=req.message))

    async def stream():
        full_response = ""
        tools_used = []
        try:
            async for event in agent.astream_events({"messages": history}, version="v2"):
                kind = event.get("event")

                if kind == "on_tool_start":
                    name = event.get("name", "")
                    inp = event.get("data", {}).get("input", {})
                    tools_used.append(name)
                    yield f"data: {json.dumps({'type': 'tool_call', 'tool': name, 'input': inp})}\n\n"
                    await asyncio.sleep(0)

                elif kind == "on_chat_model_stream":
                    chunk = event.get("data", {}).get("chunk")
                    if chunk and hasattr(chunk, "content"):
                        content = chunk.content
                        if isinstance(content, list):
                            for block in content:
                                if isinstance(block, dict) and block.get("type") == "text":
                                    text = block.get("text", "")
                                    if text:
                                        full_response += text
                                        yield f"data: {json.dumps({'type': 'token', 'content': text})}\n\n"
                                        await asyncio.sleep(0)
                        elif isinstance(content, str) and content:
                            full_response += content
                            yield f"data: {json.dumps({'type': 'token', 'content': content})}\n\n"
                            await asyncio.sleep(0)

            if full_response:
                history.append(AIMessage(content=full_response))
            sessions[req.session_id] = history
            yield f"data: {json.dumps({'type': 'done', 'tools_used': tools_used})}\n\n"

        except Exception as e:
            yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.post("/reset")
async def reset(req: ResetRequest):
    sessions.pop(req.session_id, None)
    return {"status": "ok"}


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/tools")
async def tools_list():
    return {"tools": [
        {"name": "get_pnl_summary",        "description": "P&L by desk — daily, MTD, YTD"},
        {"name": "get_liquidity_position",  "description": "Cash, T-bills, repo, credit facility, margin + alerts"},
        {"name": "get_cash_forecast",       "description": "7-day forward cash projection"},
        {"name": "run_sql_query",           "description": "Named SQL queries: top_positions, redemption_schedule"},
    ]}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=True)
import { useState, useRef, useEffect, useCallback } from 'react'
import {
  Terminal, Send, Trash2, TrendingUp, Droplets, CalendarClock,
  Layers, Award, ShieldAlert, Loader2, Check, Activity,
} from 'lucide-react'

// ─── Constants ────────────────────────────────────────────────────────────────
const SESSION_ID = Math.random().toString(36).slice(2)

const QUICK_QUERIES = [
  { label: 'Daily P&L',     icon: TrendingUp,  query: "What is today's P&L across all desks?" },
  { label: 'Liquidity',     icon: Droplets,    query: 'Show me the current liquidity position and any alerts.' },
  { label: 'Cash Forecast', icon: CalendarClock, query: 'Give me the 7-day cash forecast.' },
  { label: 'Top Holdings',  icon: Layers,      query: 'What are our top positions by market value?' },
  { label: 'Best Desk',     icon: Award,       query: 'Which trading desk has the best YTD performance?' },
  { label: 'Risk Check',    icon: ShieldAlert, query: 'Any liquidity alerts or risks I should know about? Also show upcoming redemptions.' },
]

// Maps backend tool names → display metadata for the badges.
const TOOL_META = {
  get_pnl_summary:       { label: 'P&L Database',      color: '#00c8ff' },
  get_liquidity_position:{ label: 'Liquidity API',     color: '#00e5a0' },
  get_cash_forecast:     { label: 'Cash Forecast API', color: '#a78bfa' },
  run_sql_query:         { label: 'SQL Server',        color: '#ffb020' },
}

const toolMeta = (name) => TOOL_META[name] || { label: name, color: '#7a9bb5' }

const DATA_SOURCES = ['P&L', 'Liquidity', 'Cash', 'SQL']

// ─── Markdown-lite renderer ─────────────────────────────────────────────────────
// Renders **bold**, ### / ## headings, and - / • bullets. No external deps.
function renderInline(text, keyPrefix) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) {
      return <strong key={`${keyPrefix}-b-${i}`} style={{ color: '#fff', fontWeight: 600 }}>{p.slice(2, -2)}</strong>
    }
    return <span key={`${keyPrefix}-t-${i}`}>{p}</span>
  })
}

function Markdown({ text }) {
  const lines = text.split('\n')
  const out = []
  lines.forEach((raw, i) => {
    const line = raw.replace(/\s+$/, '')
    if (line.trim() === '') {
      out.push(<div key={`sp-${i}`} style={{ height: 8 }} />)
      return
    }
    if (line.startsWith('### ')) {
      out.push(
        <div key={`h3-${i}`} style={{
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, letterSpacing: 1.5,
          textTransform: 'uppercase', color: 'var(--accent)', margin: '12px 0 4px', fontWeight: 600,
        }}>{renderInline(line.slice(4), `h3-${i}`)}</div>
      )
      return
    }
    if (line.startsWith('## ')) {
      out.push(
        <div key={`h2-${i}`} style={{
          fontSize: 16, fontWeight: 700, color: '#e6f1fb', margin: '14px 0 6px',
        }}>{renderInline(line.slice(3), `h2-${i}`)}</div>
      )
      return
    }
    const bullet = line.match(/^\s*[-•]\s+(.*)$/)
    if (bullet) {
      out.push(
        <div key={`li-${i}`} style={{ display: 'flex', gap: 8, margin: '3px 0', lineHeight: 1.55 }}>
          <span style={{ color: 'var(--accent)', fontWeight: 700, flexShrink: 0 }}>›</span>
          <span>{renderInline(bullet[1], `li-${i}`)}</span>
        </div>
      )
      return
    }
    out.push(
      <div key={`p-${i}`} style={{ lineHeight: 1.6, margin: '2px 0' }}>{renderInline(line, `p-${i}`)}</div>
    )
  })
  return <>{out}</>
}

// ─── Tool call badge ────────────────────────────────────────────────────────────
function ToolBadge({ tool, input }) {
  const meta = toolMeta(tool)
  const args = input && typeof input === 'object'
    ? Object.entries(input).map(([k, v]) => `${k}: ${v}`).join(', ')
    : ''
  return (
    <div style={{
      display: 'inline-flex', alignItems: 'center', gap: 7,
      background: `${meta.color}14`, border: `1px solid ${meta.color}55`,
      borderRadius: 6, padding: '4px 10px', marginBottom: 6, marginRight: 6,
      fontFamily: "'IBM Plex Mono', monospace", fontSize: 11.5,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: meta.color, flexShrink: 0 }} />
      <span style={{ color: meta.color, fontWeight: 600 }}>{meta.label}</span>
      {args && <span style={{ color: 'var(--text2)' }}>· {args}</span>}
    </div>
  )
}

function UsedBadge({ tool }) {
  const meta = toolMeta(tool)
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      color: meta.color, fontFamily: "'IBM Plex Mono', monospace", fontSize: 10.5,
      marginRight: 10,
    }}>
      <Check size={11} strokeWidth={3} /> {meta.label}
    </span>
  )
}

// ─── Message ────────────────────────────────────────────────────────────────────
function Message({ msg }) {
  if (msg.role === 'user') {
    return (
      <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '14px 0' }}>
        <div style={{
          maxWidth: '78%', background: 'linear-gradient(135deg, #0099cc, #00c8ff)',
          color: '#06121c', padding: '10px 14px', borderRadius: '12px 12px 2px 12px',
          fontSize: 14.5, lineHeight: 1.5, fontWeight: 500, whiteSpace: 'pre-wrap',
        }}>{msg.content}</div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', justifyContent: 'flex-start', margin: '14px 0' }}>
      <div style={{ maxWidth: '88%' }}>
        {/* live tool-call badges */}
        {msg.tools?.length > 0 && (
          <div style={{ marginBottom: 8 }}>
            {msg.tools.map((t, i) => <ToolBadge key={i} tool={t.tool} input={t.input} />)}
          </div>
        )}

        <div style={{
          background: 'var(--bg3)', border: '1px solid var(--border)',
          borderRadius: '2px 12px 12px 12px', padding: '12px 16px',
          fontSize: 14.5, color: 'var(--text)',
        }}>
          {msg.error
            ? <div style={{ color: 'var(--red)', fontFamily: "'IBM Plex Mono', monospace", fontSize: 13 }}>{msg.error}</div>
            : <Markdown text={msg.content} />}
          {msg.streaming && (
            <span style={{
              display: 'inline-block', width: 8, height: 16, marginLeft: 2,
              background: 'var(--accent)', verticalAlign: 'text-bottom',
              animation: 'blink 1s step-start infinite',
            }} />
          )}
        </div>

        {/* finalized "tools used" footer */}
        {!msg.streaming && !msg.error && msg.toolsUsed?.length > 0 && (
          <div style={{ marginTop: 7, paddingLeft: 2 }}>
            {[...new Set(msg.toolsUsed)].map((t, i) => <UsedBadge key={i} tool={t} />)}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const scrollRef = useRef(null)
  const taRef = useRef(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages])

  const autoGrow = () => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'
  }

  const send = useCallback(async (text) => {
    const message = (text ?? input).trim()
    if (!message || loading) return

    setInput('')
    if (taRef.current) taRef.current.style.height = 'auto'
    setLoading(true)

    setMessages((m) => [
      ...m,
      { role: 'user', content: message },
      { role: 'assistant', content: '', tools: [], toolsUsed: [], streaming: true, error: null },
    ])

    const updateLast = (fn) =>
      setMessages((m) => {
        const copy = [...m]
        copy[copy.length - 1] = fn(copy[copy.length - 1])
        return copy
      })

    try {
      const res = await fetch('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: SESSION_ID, message }),
      })
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const frames = buffer.split('\n\n')
        buffer = frames.pop() // keep last (possibly partial) frame

        for (const frame of frames) {
          const line = frame.split('\n').find((l) => l.startsWith('data: '))
          if (!line) continue
          let evt
          try { evt = JSON.parse(line.slice(6)) } catch { continue }

          if (evt.type === 'token') {
            updateLast((a) => ({ ...a, content: a.content + evt.content }))
          } else if (evt.type === 'tool_call') {
            updateLast((a) => ({ ...a, tools: [...a.tools, { tool: evt.tool, input: evt.input }] }))
          } else if (evt.type === 'done') {
            updateLast((a) => ({ ...a, streaming: false, toolsUsed: evt.tools_used || [] }))
          } else if (evt.type === 'error') {
            updateLast((a) => ({ ...a, streaming: false, error: `⚠️ ${evt.message}` }))
          }
        }
      }
      updateLast((a) => (a.streaming ? { ...a, streaming: false } : a))
    } catch (e) {
      updateLast((a) => ({
        ...a,
        streaming: false,
        error: '⚠️ Could not connect to agent. Is the backend running on :8000?',
      }))
    } finally {
      setLoading(false)
    }
  }, [input, loading])

  const clearSession = async () => {
    try {
      await fetch('/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: SESSION_ID }),
      })
    } catch { /* ignore — clear UI regardless */ }
    setMessages([])
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send()
    }
  }

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
      <style>{`
        @keyframes blink { 50% { opacity: 0; } }
        @keyframes spin  { to { transform: rotate(360deg); } }
        @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: .35; } }
        .qbtn:hover:not(:disabled) { background: var(--bg3) !important; border-color: var(--border2) !important; color: var(--text) !important; }
        .qbtn:disabled { opacity: .45; cursor: not-allowed; }
        textarea::placeholder { color: var(--text3); }
        textarea:focus { outline: none; border-color: var(--accent2) !important; }
        .clearbtn:hover { background: #ff4d6a18 !important; border-color: #ff4d6a55 !important; color: var(--red) !important; }
      `}</style>

      {/* ─── Sidebar ─── */}
      <aside style={{
        width: 220, flexShrink: 0, background: 'var(--bg2)', borderRight: '1px solid var(--border)',
        display: 'flex', flexDirection: 'column', padding: '18px 14px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 26 }}>
          <div style={{
            width: 34, height: 34, borderRadius: 8, background: 'linear-gradient(135deg, #0099cc, #00c8ff)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <Terminal size={18} color="#06121c" strokeWidth={2.5} />
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: 0.5, color: '#e6f1fb', lineHeight: 1 }}>TREASURY</div>
            <div style={{
              fontFamily: "'IBM Plex Mono', monospace", fontSize: 8.5, letterSpacing: 1.2,
              color: 'var(--text2)', marginTop: 3, textTransform: 'uppercase',
            }}>Intelligence Agent</div>
          </div>
        </div>

        <div style={{
          fontFamily: "'IBM Plex Mono', monospace", fontSize: 9.5, letterSpacing: 1.5,
          color: 'var(--text3)', textTransform: 'uppercase', marginBottom: 10, paddingLeft: 2,
        }}>Quick Queries</div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
          {QUICK_QUERIES.map((q) => {
            const Icon = q.icon
            return (
              <button
                key={q.label}
                className="qbtn"
                disabled={loading}
                onClick={() => send(q.query)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 9, textAlign: 'left',
                  background: 'transparent', border: '1px solid var(--border)', borderRadius: 8,
                  padding: '9px 11px', color: 'var(--text2)', fontSize: 13, fontFamily: 'inherit',
                  cursor: 'pointer', transition: 'all .15s',
                }}
              >
                <Icon size={15} style={{ flexShrink: 0 }} />
                {q.label}
              </button>
            )
          })}
        </div>

        <button
          className="clearbtn"
          onClick={clearSession}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
            background: 'transparent', border: '1px solid var(--border)', borderRadius: 8,
            padding: '9px', color: 'var(--text2)', fontSize: 12.5, fontFamily: 'inherit',
            cursor: 'pointer', transition: 'all .15s', marginTop: 10,
          }}
        >
          <Trash2 size={14} /> Clear Session
        </button>
      </aside>

      {/* ─── Main ─── */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* status bar */}
        <header style={{
          height: 50, flexShrink: 0, borderBottom: '1px solid var(--border)', background: 'var(--bg2)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 20px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 12.5, color: 'var(--text2)' }}>
            <span style={{
              width: 8, height: 8, borderRadius: '50%', background: 'var(--green)',
              boxShadow: '0 0 8px var(--green)', animation: 'pulse 2s infinite', flexShrink: 0,
            }} />
            Agent Online
            <span style={{ color: 'var(--text3)' }}>·</span>
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text3)' }}>
              Session {SESSION_ID.slice(0, 8)}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {DATA_SOURCES.map((s) => (
              <span key={s} style={{
                fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, letterSpacing: 0.5,
                color: 'var(--text2)', background: 'var(--bg3)', border: '1px solid var(--border)',
                borderRadius: 5, padding: '3px 8px',
              }}>{s}</span>
            ))}
          </div>
        </header>

        {/* messages */}
        <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: '8px 24px' }}>
          <div style={{ maxWidth: 820, margin: '0 auto' }}>
            {messages.length === 0 && (
              <div style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                height: '70vh', textAlign: 'center', color: 'var(--text3)',
              }}>
                <div style={{
                  width: 56, height: 56, borderRadius: 14, border: '1px solid var(--border2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 18,
                }}>
                  <Activity size={26} color="var(--accent)" />
                </div>
                <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--text)', marginBottom: 8 }}>
                  Treasury Intelligence Agent
                </div>
                <div style={{ fontSize: 13.5, maxWidth: 380, lineHeight: 1.6 }}>
                  Ask about P&amp;L, liquidity, cash forecasts, and positions — or pick a quick query
                  from the left to get started.
                </div>
              </div>
            )}
            {messages.map((m, i) => <Message key={i} msg={m} />)}
          </div>
        </div>

        {/* input */}
        <div style={{ flexShrink: 0, borderTop: '1px solid var(--border)', background: 'var(--bg2)', padding: '14px 24px 10px' }}>
          <div style={{ maxWidth: 820, margin: '0 auto' }}>
            <div style={{
              display: 'flex', alignItems: 'flex-end', gap: 10, background: 'var(--bg3)',
              border: '1px solid var(--border)', borderRadius: 12, padding: '8px 8px 8px 14px',
            }}>
              <textarea
                ref={taRef}
                rows={1}
                value={input}
                onChange={(e) => { setInput(e.target.value); autoGrow() }}
                onKeyDown={onKeyDown}
                disabled={loading}
                placeholder="Ask about P&L, liquidity, positions, cash flow…"
                style={{
                  flex: 1, resize: 'none', background: 'transparent', border: 'none',
                  color: 'var(--text)', fontSize: 14.5, fontFamily: 'inherit', lineHeight: 1.5,
                  maxHeight: 120, padding: '5px 0',
                }}
              />
              <button
                onClick={() => send()}
                disabled={loading || !input.trim()}
                style={{
                  width: 38, height: 38, flexShrink: 0, borderRadius: 9, border: 'none',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
                  background: input.trim() && !loading ? 'linear-gradient(135deg, #0099cc, #00c8ff)' : 'var(--border)',
                  transition: 'all .15s',
                }}
              >
                {loading
                  ? <Loader2 size={17} color="var(--text2)" style={{ animation: 'spin 1s linear infinite' }} />
                  : <Send size={16} color={input.trim() ? '#06121c' : 'var(--text3)'} strokeWidth={2.4} />}
              </button>
            </div>
            <div style={{
              textAlign: 'center', marginTop: 8, fontSize: 11, color: 'var(--text3)',
              fontFamily: "'IBM Plex Mono', monospace",
            }}>
              Enter to send · Shift+Enter for newline · Demo data — not real trading data
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

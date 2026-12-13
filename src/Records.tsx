import { useEffect, useMemo, useState } from 'react'
import { toHex, type Hex, type TransactionReceipt } from 'viem'
import { call, history, readBook, SCAN, watchBook, type Row, type Tx } from './chain'
import { encrypt, type ContentKey } from './crypto'

const KINDS: Record<string, [string, string]> = {
  decision: ['决策', '#2F5FD0'],
  finding: ['发现', '#0F8A6A'],
  change: ['', '#7A5BD0'],
  todo: ['待办', '#C07A12'],
  lesson: ['教训', '#C23B4A'],
}
const STATUS: Record<string, string> = { open: '进行中', done: '已完成', dropped: '放弃' }
const SOURCES = [
  ['host', '机器'],
  ['agent', 'agent'],
  ['session', '会话'],
] as const
type Src = (typeof SOURCES)[number][0]

const prio = (r: Row) => r.priority ?? 0
const closedTodo = (r: Row) => r.kind === 'todo' && r.status !== 'open'
const sessionLabel = (r: Row) => (r.session_name || '').trim() || (r.session || '').slice(0, 8)
const srcValue = (r: Row, k: Src) => (k === 'session' ? sessionLabel(r) : r[k] || '')

type Send = (data: Hex) => Promise<TransactionReceipt>

export default function Records({ owner, send, open, ck, onSetup }: { owner: Hex; send: Send; open: boolean; ck: ContentKey; onSetup: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [kind, setKind] = useState('all')
  const [removed, setRemoved] = useState(false)
  const [newest, setNewest] = useState(false)
  const [more, setMore] = useState<Record<string, boolean>>({})
  const [showHidden, setShowHidden] = useState(false)
  const [src, setSrc] = useState<Record<Src, string>>({ host: 'all', agent: 'all', session: 'all' })
  const [voteErr, setVoteErr] = useState('')
  const [toast, setToast] = useState<{ row: Row; prev: number } | null>(null)

  useEffect(() => {
    const load = () => readBook(ck, owner).then(setRows, (e) => setErr(String(e.message || e)))
    load()
    return watchBook(owner, load)
  }, [owner, ck])

  const base = useMemo(() => (rows || []).filter((r) => (removed ? prio(r) < 0 : prio(r) >= 0)), [rows, removed])
  const removedCount = (rows || []).filter((r) => prio(r) < 0).length

  const shown = useMemo(() => {
    const list = base.filter(
      (r) =>
        (kind === 'all' || r.kind === kind) &&
        SOURCES.every(([k]) => src[k] === 'all' || srcValue(r, k) === src[k]),
    )
    const order = new Map(list.map((r, i) => [r.id, i]))
    if (newest) return list
    return list.sort(
      (a, b) =>
        Number(closedTodo(a)) - Number(closedTodo(b)) || prio(b) - prio(a) || order.get(a.id)! - order.get(b.id)!,
    )
  }, [base, kind, src, newest])

  const setPrio = (id: number, p: number) => setRows((rs) => rs!.map((x) => (x.id === id ? { ...x, priority: p } : x)))

  // Shown at once, confirmed by the chain a couple of seconds later.
  async function onVote(r: Row, dir: 'up' | 'down') {
    const prev = prio(r)
    const p = prev + (dir === 'up' ? 1 : -1)
    setPrio(r.id, p)
    if (!removed && p < 0) setToast({ row: r, prev })
    try {
      await send(call.vote(r.id, dir === 'up'))
    } catch (e) {
      setPrio(r.id, prev)
      setVoteErr(String((e as Error).message || e))
    }
  }

  async function onErase(r: Row) {
    if (!confirm(`删除 #${r.id}「${r.title}」？删除后网页和 agent 都不再显示它。`)) return
    const before = rows
    setRows((rs) => rs!.filter((x) => x.id !== r.id))
    try {
      await send(call.erase(r.id))
    } catch (e) {
      setRows(before)
      setVoteErr(String((e as Error).message || e))
    }
  }

  // A session's name and hidden flag go on chain together; the newest entry wins.
  async function nameSessions(label: string, name: string | null, hidden: boolean) {
    const ids = [...new Set((rows || []).filter((r) => r.session && sessionLabel(r) === label).map((r) => r.session!))]
    if (ids.length === 0) return
    const before = rows
    setRows((rs) => rs!.map((x) => (x.session && ids.includes(x.session) ? { ...x, session_name: name, session_hidden: hidden } : x)))
    try {
      for (const session of ids) await send(call.nameSession(toHex(await encrypt(ck, JSON.stringify({ session, name, hidden })))))
    } catch (e) {
      setRows(before)
      setVoteErr(String((e as Error).message || e))
    }
  }

  function rename(label: string) {
    const name = prompt('会话的新名字', label)?.trim()
    if (!name || name === label) return
    const hidden = (rows || []).some((r) => sessionLabel(r) === label && r.session_hidden)
    setSrc((s) => ({ ...s, session: name }))
    nameSessions(label, name, hidden)
  }

  function hide(label: string, hidden: boolean) {
    const r = (rows || []).find((x) => sessionLabel(x) === label)
    if (hidden) setSrc((s) => ({ ...s, session: 'all' }))
    nameSessions(label, r?.session_name ?? null, hidden)
  }

  async function undo() {
    if (!toast) return
    const { row, prev } = toast
    setToast(null)
    setPrio(row.id, prev)
    try {
      await send(call.vote(row.id, true))
    } catch (e) {
      setVoteErr(String((e as Error).message || e))
    }
  }

  const counts = (k: Src) => {
    const m = new Map<string, number>()
    base.forEach((r) => {
      const v = srcValue(r, k)
      if (v) m.set(v, (m.get(v) || 0) + 1)
    })
    // base is newest first, so insertion order is most recently active first.
    return [...m.entries()]
  }
  const hiddenLabels = new Set(base.filter((r) => r.session_hidden).map(sessionLabel))
  const TOP = 5

  const active: [string, () => void][] = [
    ...(newest ? [['最新', () => setNewest(false)] as [string, () => void]] : []),
    ...(removed ? [['垃圾桶', () => setRemoved(false)] as [string, () => void]] : []),
    ...(kind !== 'all' ? [[`类型：${KINDS[kind]?.[0] ?? kind}`, () => setKind('all')] as [string, () => void]] : []),
    ...SOURCES.filter(([k]) => src[k] !== 'all').map(
      ([k, label]) => [`${label}：${src[k]}`, () => setSrc({ ...src, [k]: 'all' })] as [string, () => void],
    ),
  ]

  if (err) return <p className="err">出错了：{err}</p>
  if (!rows) return <p className="muted">加载中…</p>
  if (rows.length === 0) return <Welcome onSetup={onSetup} />

  return (
    <>
      <div className="bar">
        {!open && active.map(([label, clear]) => (
          <span className="chip on" key={label}>
            {label} <button aria-label={`去掉 ${label}`} onClick={clear}>✕</button>
          </span>
        ))}
        <span className="muted">{shown.length} 条</span>
      </div>
      {voteErr && <p className="err">没成功：{voteErr} <button onClick={() => setVoteErr('')}>✕</button></p>}
      {open && (
        <div className="filters">
          <div className="group">
            <Chip on={newest} onClick={() => setNewest(!newest)}>最新</Chip>
            <Chip on={kind === 'all' && !removed} onClick={() => { setKind('all'); setRemoved(false) }}>全部</Chip>
            {Object.entries(KINDS).filter(([k]) => k !== 'change').map(([k, [label]]) => (
              <Chip key={k} on={kind === k} onClick={() => setKind(k)}>{label}</Chip>
            ))}
            <Chip on={removed} onClick={() => setRemoved(!removed)}>垃圾桶 {removedCount}</Chip>
          </div>
          {SOURCES.map(([k, label]) => (
            <div className="group" key={k}>
              <span className="glabel">{label}</span>
              <Chip on={src[k] === 'all'} onClick={() => setSrc({ ...src, [k]: 'all' })}>全部</Chip>
              {(() => {
                const all = counts(k)
                const visible = all.filter(([v]) => k !== 'session' || !hiddenLabels.has(v))
                const hidden = all.filter(([v]) => k === 'session' && hiddenLabels.has(v))
                const top = more[k] ? visible : visible.filter(([v], i) => i < TOP || src[k] === v)
                const chip = ([v, n]: [string, number]) => (
                  <Chip key={v} on={src[k] === v} onClick={() => setSrc({ ...src, [k]: v })}>{v} {n}</Chip>
                )
                return (
                  <>
                    {top.map(chip)}
                    {visible.length > TOP && (
                      <button className="chip" onClick={() => setMore({ ...more, [k]: !more[k] })}>
                        {more[k] ? '收起' : `更多 ${visible.length - TOP}`}
                      </button>
                    )}
                    {hidden.length > 0 && (
                      <button className={showHidden ? 'chip on' : 'chip'} onClick={() => setShowHidden(!showHidden)}>已隐藏 {hidden.length}</button>
                    )}
                    {showHidden && hidden.map(chip)}
                    {k === 'session' && src.session !== 'all' && (
                      <>
                        <button className="chip" onClick={() => rename(src.session)}>✎ 改名</button>
                        {hiddenLabels.has(src.session)
                          ? <button className="chip" onClick={() => hide(src.session, false)}>取消隐藏</button>
                          : <button className="chip" onClick={() => hide(src.session, true)}>隐藏</button>}
                      </>
                    )}
                  </>
                )
              })()}
            </div>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="muted">没有记录。</p>}
      {shown.map((r) => <Card key={r.id} r={r} onVote={onVote} onErase={onErase} />)}
      {toast && (
        <div className="toast">
          #{toast.row.id} 已进垃圾桶 <button onClick={undo}>撤销</button>
        </div>
      )}
    </>
  )
}

function Welcome({ onSetup }: { onSetup: () => void }) {
  return (
    <section className="welcome">
      <h2>欢迎来到烂笔头</h2>
      <p>你的 agent（比如 Claude Code）干活时，会把定下的决定、查到的发现、上线的改动、还没做的待办、被你纠正过的教训，随手记在这里。你只要看，用 ▲/▼ 排优先级。</p>
      <p>内容在 agent 那台机器上加密，写进你自己在链上的本子，只有你能读。gas 免费，不用确认交易。</p>
      <ol>
        <li>点下面的「添加 agent」，给要干活的那台机器起个名字。</li>
        <li>复制页面给的命令，到那台机器的终端里运行一次：它会装好 skill，存好钥匙。</li>
        <li>在那台机器上照常用 Claude Code，它记下的东西几秒后就出现在这里。</li>
      </ol>
      <button className="primary" onClick={onSetup}>添加 agent</button>
    </section>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button className={on ? 'chip on' : 'chip'} onClick={onClick}>{children}</button>
}

function Card({ r, onVote, onErase }: { r: Row; onVote: (r: Row, d: 'up' | 'down') => void; onErase: (r: Row) => void }) {
  const [label, color] = KINDS[r.kind] ?? [r.kind, '#888']
  const closed = closedTodo(r)
  const tag = closed ? STATUS[r.status] ?? r.status : label
  const source = [r.host, r.agent, sessionLabel(r)].filter(Boolean).join(' · ')
  const [txs, setTxs] = useState<Tx[] | 'loading' | string | null>(null)
  const toggleTxs = () => {
    if (txs) return setTxs(null)
    setTxs('loading')
    history(r.id).then(setTxs, (e) => setTxs(`读取失败：${e.message || e}`))
  }
  return (
    <article className="card" style={{ borderLeftColor: closed ? '#9A9A9A' : color }}>
      <div className="meta">
        {tag && <b style={{ color: closed ? '#9A9A9A' : color, textDecoration: r.status === 'dropped' ? 'line-through' : undefined }}>{tag}</b>}
        <span>#{r.id}</span>
        <span>{new Date(r.ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
        <span>{r.topic}</span>
        {r.kind !== 'todo' && <span className={r.status === 'dropped' ? 'strike' : ''}>{STATUS[r.status] ?? r.status}</span>}
      </div>
      {source && <div className="src">{source}</div>}
      <h3>{r.title}</h3>
      {r.body && <p className="body">{r.body}</p>}
      {r.refs?.length ? (
        <div className="refs">{r.refs.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer">{u.replace(/^https?:\/\/(www\.)?/, '')}</a>)}</div>
      ) : null}
      <div className="votes">
        <button className="chain" title="删除这条" onClick={() => onErase(r)}>删除</button>
        <button className="chain" title="链上交易" onClick={toggleTxs}>{txs ? '收起' : '链上'}</button>
        <button aria-label="顶" title="顶" onClick={() => onVote(r, 'up')}>▲</button>
        <span>{prio(r)}</span>
        <button aria-label="踩" title="踩" onClick={() => onVote(r, 'down')}>▼</button>
      </div>
      {txs === 'loading' ? (
        <p className="muted txs">读取中…</p>
      ) : typeof txs === 'string' ? (
        <p className="err txs">{txs}</p>
      ) : txs ? (
        <ul className="txs">
          {txs.map((t) => (
            <li key={t.hash + t.what}>
              <span>{new Date(t.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
              <span>{t.what}</span>
              <a href={`${SCAN}/tx/${t.hash}`} target="_blank" rel="noreferrer">{t.hash.slice(0, 10)}…</a>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  )
}

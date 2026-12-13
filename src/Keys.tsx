import { useEffect, useState } from 'react'
import { toHex, type Hex, type TransactionReceipt } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { formatEther } from 'viem'
import { call, consent, readAgents, SCAN, type Agent } from './chain'
import { encrypt, type ContentKey } from './crypto'

type Send = (data: Hex) => Promise<TransactionReceipt>
const AGENTS: [string, string][] = [
  ['claude-code', 'Claude Code'],
  ['codex', 'Codex'],
  ['cursor', 'Cursor'],
  ['claude-desktop', 'Claude 桌面版'],
  ['antigravity', 'Antigravity CLI（agy）'],
  ['other', '其他'],
]
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

export default function Keys({ owner, send, ck }: { owner: Hex; send: Send; ck: ContentKey }) {
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [name, setName] = useState('我的电脑')
  const [fresh, setFresh] = useState<{ name: string; key: Hex } | null>(null)
  const [copied, setCopied] = useState('')
  const [targets, setTargets] = useState<string[]>(['claude-code'])
  const [open, setOpen] = useState('')
  const toggle = (t: string) => setTargets((ts) => (ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t]))

  const load = () => readAgents(ck, owner).then(setAgents, (e) => setErr(String(e.message || e)))
  useEffect(() => {
    load()
  }, [owner, ck]) // eslint-disable-line react-hooks/exhaustive-deps

  // The agent's key is made here, in the browser; only its address goes on chain.
  async function create() {
    setErr('')
    setBusy('正在上链授权…')
    try {
      const key = generatePrivateKey()
      const n = name.trim() || '我的电脑'
      await send(call.authorize(privateKeyToAddress(key), toHex(await encrypt(ck, n)), await consent(owner, key)))
      setFresh({ name: n, key })
      setCopied('')
      load()
    } catch (e) {
      setErr(`添加失败：${(e as Error).message}`)
    } finally {
      setBusy('')
    }
  }

  async function revoke(a: Agent) {
    if (!confirm(`作废「${a.name}」？作废后，这个 agent 就不能再写了。`)) return
    setBusy('正在上链作废…')
    try {
      await send(call.revoke(a.address))
      load()
    } catch (e) {
      setErr(`作废失败：${(e as Error).message}`)
    } finally {
      setBusy('')
    }
  }

  const file = (name: string, value: string) =>
    `printf '%s' '${value}' > ~/.config/agent-memory/${name} && chmod 600 ~/.config/agent-memory/${name}`
  const install = (target: string) => [
    'python3 -m pip install --user -q eth-account cryptography 2>/dev/null || python3 -m pip install --user -q --break-system-packages eth-account cryptography',
      'git -C ~/.claude/inkstub-skills pull -q 2>/dev/null || git clone -q https://github.com/inkstub-app/inkstub-skills ~/.claude/inkstub-skills',
    `python3 ~/.claude/inkstub-skills/agent-memory/scripts/install.py ${target}`,
  ]
  const command = (key: string, content: string, target: string) =>
    [`mkdir -p ~/.config/agent-memory ~/.claude/skills && ${file('agent_key', key)} && ${file('content_key', content)}`, ...install(target)].join('\n')
  const mask = (key: string) => `${key.slice(0, 8)}${'•'.repeat(12)}${key.slice(-4)}`
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => setCopied(what))

  const picker = (show: (t: string) => string, full: (t: string) => string) => (
    <>
      <div className="group">
        {AGENTS.map(([t, label]) => (
          <button key={t} className={targets.includes(t) ? 'chip on' : 'chip'} onClick={() => toggle(t)}>{label}</button>
        ))}
      </div>
      {AGENTS.filter(([t]) => targets.includes(t)).map(([t, label]) => (
        <div key={t}>
          <p><b>{label}</b>{t === 'other' ? '：运行后会打印一段说明，放进它的说明文件（比如 AGENTS.md）' : ''}</p>
          <pre>{show(t)}</pre>
          <button onClick={() => copy(full(t), t)}>{copied === t ? '已复制' : `复制 ${label} 的命令`}</button>
        </div>
      ))}
    </>
  )

  return (
    <section>
      <p className="muted">每台机器或每个 agent 一把 agent 密钥，它在链上替你写烂笔头。丢了就作废再加一个。agent 的 gas（INKSTUB）不够时会自动补，不用管。</p>
      <div className="bar">
        <label htmlFor="kname" className="muted">名字</label>
        <input id="kname" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={!!busy} onClick={create}>添加 agent</button>
        {busy && <span className="muted">{busy}</span>}
      </div>
      {fresh && (
        <div className="fresh">
          <p><b>「{fresh.name}」的 agent 密钥只显示这一次，请现在复制保存。</b></p>
          <p className="muted">这台机器上用哪个 agent？可以多选，每个给一段完整的命令，粘贴到终端运行即可（页面上遮住了密钥，复制的是完整的）。Mac、Linux 直接用；Windows 请在 Git Bash 或 WSL 里运行。</p>
          {picker((t) => command(mask(fresh.key), mask(ck.raw), t), (t) => command(fresh.key, ck.raw, t))}
          <div className="bar">
            <button onClick={() => setFresh(null)}>我已保存</button>
          </div>
        </div>
      )}
      {err && <p className="err">{err}</p>}
      {!agents ? (
        <p className="muted">加载中…</p>
      ) : agents.length === 0 ? (
        <p className="muted">还没有 agent。</p>
      ) : (
        agents.map((a) => (
          <div key={a.address}>
          <article className="card keyrow">
            <div>
              <h3>{a.name}</h3>
              <div className="src">
                <a href={`${SCAN}/address/${a.address}`} target="_blank" rel="noreferrer"><code>{short(a.address)}</code></a>
                {a.balance != null && ` · ${Number(formatEther(a.balance)).toFixed(4)} INKSTUB`}
              </div>
            </div>
            <div className="bar">
              <button onClick={() => { setOpen(open === a.address ? '' : a.address); setCopied('') }}>{open === a.address ? '收起' : '装到其他 agent'}</button>
              <button disabled={!!busy} onClick={() => revoke(a)}>作废</button>
            </div>
          </article>
          {open === a.address && (
            <div className="fresh">
              <p className="muted">在已经装过「{a.name}」的那台机器上，给其他 agent 也装上。可以多选，每个给一段命令，不含密钥，用的是那台机器上已有的密钥。Windows 请在 Git Bash 或 WSL 里运行。</p>
              {picker((t) => install(t).join('\n'), (t) => install(t).join('\n'))}
            </div>
          )}
          </div>
        ))
      )}
    </section>
  )
}

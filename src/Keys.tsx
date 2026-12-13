import { useEffect, useState } from 'react'
import { toHex, type Hex, type TransactionReceipt } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { formatEther } from 'viem'
import { call, consent, readAgents, SCAN, type Agent } from './chain'
import { encrypt, type ContentKey } from './crypto'

type Send = (data: Hex) => Promise<TransactionReceipt>
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

export default function Keys({ owner, send, ck }: { owner: Hex; send: Send; ck: ContentKey }) {
  const [agents, setAgents] = useState<Agent[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [name, setName] = useState('我的电脑')
  const [fresh, setFresh] = useState<{ name: string; key: Hex } | null>(null)
  const [copied, setCopied] = useState('')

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
  const command = (key: string, content: string) =>
    [
      `mkdir -p ~/.config/agent-memory ~/.claude/skills && ${file('agent_key', key)} && ${file('content_key', content)}`,
      'python3 -m pip install --user -q eth-account cryptography 2>/dev/null || python3 -m pip install --user -q --break-system-packages eth-account cryptography',
      '[ -d ~/.claude/inkstub-skills ] || git clone -q https://github.com/inkstub-app/inkstub-skills ~/.claude/inkstub-skills',
      '[ -e ~/.claude/skills/agent-memory ] || ln -s ~/.claude/inkstub-skills/agent-memory ~/.claude/skills/agent-memory',
    ].join('\n')
  const mask = (key: string) => `${key.slice(0, 8)}${'•'.repeat(12)}${key.slice(-4)}`
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => setCopied(what))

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
          <p className="muted">在 agent 所在的机器上，把这段命令整个粘贴到终端运行（页面上遮住了密钥，复制的是完整的）。Mac、Linux 直接用；Windows 请在 Git Bash 或 WSL 里运行。</p>
          <pre>{command(mask(fresh.key), mask(ck.raw))}</pre>
          <div className="bar">
            <button onClick={() => copy(command(fresh.key, ck.raw), 'cmd')}>{copied ? '已复制' : '复制命令'}</button>
            <button onClick={() => setFresh(null)}>我已保存</button>
          </div>
          <p className="muted">Claude Code 装完就会自动用上。Cursor、Claude 桌面版、Codex、Gemini CLI 等，再在它的 MCP 设置里加一行，见<a href="https://github.com/inkstub-app/inkstub-skills#其他-agentmcp" target="_blank" rel="noreferrer">接入说明</a>。</p>
        </div>
      )}
      {err && <p className="err">{err}</p>}
      {!agents ? (
        <p className="muted">加载中…</p>
      ) : agents.length === 0 ? (
        <p className="muted">还没有 agent。</p>
      ) : (
        agents.map((a) => (
          <article className="card keyrow" key={a.address}>
            <div>
              <h3>{a.name}</h3>
              <div className="src">
                <a href={`${SCAN}/address/${a.address}`} target="_blank" rel="noreferrer"><code>{short(a.address)}</code></a>
                {a.balance != null && ` · ${Number(formatEther(a.balance)).toFixed(4)} INKSTUB`}
              </div>
            </div>
            <button disabled={!!busy} onClick={() => revoke(a)}>作废</button>
          </article>
        ))
      )}
    </section>
  )
}

import { useState } from 'react'
import type { Hex, TransactionReceipt } from 'viem'
import type { ContentKey } from './crypto'
import { approve, clearPairRequest, type PairRequest } from './pairing'

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

export default function Pair({ req, owner, ck, send, onDone }: {
  req: PairRequest
  owner: Hex
  ck: ContentKey
  send: (data: Hex) => Promise<TransactionReceipt>
  onDone: () => void
}) {
  const [name, setName] = useState(req.n || '我的电脑')
  const [step, setStep] = useState('')
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(false)

  async function go() {
    setErr('')
    try {
      await approve(req, name.trim() || '我的电脑', owner, ck, send, setStep)
      clearPairRequest()
      setOk(true)
    } catch (e) {
      setErr(String((e as Error).message || e))
    } finally {
      setStep('')
    }
  }
  const no = () => {
    clearPairRequest()
    onDone()
  }

  if (ok)
    return (
      <div className="fresh">
        <p><b>「{name}」接上了。</b>回到 agent 那边再试一次就能用。</p>
        <button onClick={onDone}>好</button>
      </div>
    )
  return (
    <div className="fresh">
      <p><b>有一个 agent 请求接入你的烂笔头</b></p>
      <p className="muted small">地址 <code>{short(req.a)}</code>。授权后它能读写你的全部记录。只授权你自己的 agent 刚刚给你的链接；别人发给你的链接不要点授权。</p>
      <div className="bar">
        <label htmlFor="pname" className="muted">名字</label>
        <input id="pname" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={!!step} onClick={go}>授权</button>
        <button disabled={!!step} onClick={no}>不是我的</button>
        {step && <span className="muted">{step}</span>}
      </div>
      {err && <p className="err">没成功：{err}</p>}
    </div>
  )
}

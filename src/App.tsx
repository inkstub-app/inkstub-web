import { useCallback, useEffect, useRef, useState } from 'react'
import { usePrivy, useSendTransaction, useSignMessage, useWallets } from '@privy-io/react-auth'
import type { Hex } from 'viem'
import { formatEther } from 'viem'
import { client, CONTRACT, FAUCET, SCAN } from './chain'
import { deriveKey, KEY_MESSAGE, type ContentKey } from './crypto'
import Records from './Records'
import Keys from './Keys'
import Pair from './Pair'
import { readPairRequest } from './pairing'

export default function App() {
  const { ready, authenticated, login, logout, user, getAccessToken } = usePrivy()
  const [menu, setMenu] = useState(false)
  const email = user?.google?.email ?? user?.email?.address ?? ''
  const [tab, setTab] = useState<'records' | 'keys'>('records')
  const [filters, setFilters] = useState(false)
  const { wallets } = useWallets()
  const { signMessage } = useSignMessage()
  const wallet = wallets.find((w) => w.walletClientType === 'privy')
  const [ck, setCk] = useState<ContentKey | null>(null)
  const [keyErr, setKeyErr] = useState('')
  const [pairReq, setPairReq] = useState(readPairRequest)

  // The content key comes from the wallet signing a fixed sentence: same
  // wallet, same signature, same key, on any device.
  const unlock = useCallback(async () => {
    setKeyErr('')
    try {
      const { signature } = await signMessage({ message: KEY_MESSAGE }, { uiOptions: { showWalletUIs: false } })
      setCk(await deriveKey(signature))
    } catch (e) {
      setKeyErr(String((e as Error).message || e))
    }
  }, [signMessage])
  const { sendTransaction } = useSendTransaction()
  const silent = { uiOptions: { showWalletUIs: false } }

  // Every write is a transaction from this wallet; the faucet gives it gas.
  const [balance, setBalance] = useState<bigint | null>(null)
  const refresh = useCallback(async () => {
    if (wallet) setBalance(await client.getBalance({ address: wallet.address as Hex }))
  }, [wallet])

  // Gas is free: a signed-in wallet that runs low is topped up by the faucet.
  const topUp = useCallback(async () => {
    const from = wallet!.address as Hex
    if ((await client.getBalance({ address: from })) >= 5n * 10n ** 17n) return
    const { signature } = await signMessage({ message: `Inkstub gas for ${user!.id}` }, silent)
    const r = await fetch(FAUCET + '/grant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getAccessToken()}` },
      body: JSON.stringify({ address: from, signature }),
    })
    if (!r.ok) throw new Error('领 gas 失败：' + ((await r.json().catch(() => ({}))).error || r.status))
  }, [wallet, user, signMessage, getAccessToken]) // eslint-disable-line react-hooks/exhaustive-deps

  // Every write is a transaction from this wallet, sent one at a time so two never share a nonce.
  const sendNow = useCallback(
    async (data: Hex) => {
      await topUp()
      const from = wallet!.address as Hex
      const { hash } = await sendTransaction({ to: CONTRACT, data, chainId: 79111 }, { ...silent, address: from })
      const rc = await client.waitForTransactionReceipt({ hash })
      refresh()
      if (rc.status !== 'success') throw new Error('交易失败')
      return rc
    },
    [wallet, topUp, sendTransaction, refresh], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const latest = useRef(sendNow)
  latest.current = sendNow
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const send = useCallback((data: Hex) => {
    const run = queue.current.then(() => latest.current(data))
    queue.current = run.catch(() => {})
    return run
  }, [])
  useEffect(() => {
    if (ck) topUp().catch(() => {}).finally(refresh)
  }, [ck]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (authenticated && wallet && !ck) unlock()
  }, [authenticated, wallet, ck, unlock])
  useEffect(() => {
    if (!authenticated) setCk(null)
  }, [authenticated])
  return (
    <main className={ready && !authenticated ? 'wide' : undefined}>
      <header>
        <div className="left">
          {authenticated && tab === 'records' && (
            <button className={filters ? 'icon on' : 'icon'} aria-label="筛选" title="筛选" onClick={() => setFilters(!filters)}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M4 7h16M7 12h10M10 17h4" />
              </svg>
            </button>
          )}
          <h1>
            <button className="title" onClick={() => setTab('records')}>
              <img src="/favicon.svg" alt="" width="28" height="28" /> <span className="brand">烂笔头</span>
            </button>
          </h1>
        </div>
        {authenticated && (
          <div className="account">
            <button className={menu ? 'avatar on' : 'avatar'} aria-label="账户" onClick={() => setMenu(!menu)}>
              {(email || '?').slice(0, 1).toUpperCase()}
            </button>
            {menu && (
              <>
                <div className="scrim" onClick={() => setMenu(false)} />
                <div className="menu" onClick={() => setMenu(false)}>
                  <div className="muted small">{email}</div>
                  <button onClick={() => setTab('keys')}>agent 密钥</button>
                  {wallet && (
                    <a href={`${SCAN}/address/${wallet.address}`} target="_blank" rel="noreferrer">
                      钱包余额 {balance == null ? '…' : Number(formatEther(balance)).toFixed(2)} INKSTUB
                    </a>
                  )}
                  <button onClick={logout}>退出</button>
                </div>
              </>
            )}
          </div>
        )}
      </header>
      {!ready ? (
        <p className="muted">加载中…</p>
      ) : !authenticated ? (
        <>
        {pairReq && <p className="fresh"><b>有一个 agent 请求接入你的烂笔头。</b>用 Google 登录后就能授权。</p>}
        <section className="hero">
          <div className="pitch">
            <h2 className="kicker">好记性不如烂笔头</h2>
            <ul className="points">
              <li><b>记</b><span>agent 每做完一件事，自己写一条：决策、发现、待办、教训。</span></li>
              <li><b>锁</b><span>在你的机器上加密后才上链，只有你能读，不用你维护服务器。</span></li>
              <li><b>看</b><span>在手机上翻，▲ 把要紧的顶上去，▼ 把不要的沉下去。</span></li>
            </ul>
            <button className="primary big" onClick={login}>用 Google 登录</button>
            <p className="muted small">免费，不用注册别的，Google 账号登录就行。</p>
          </div>
          <img className="demo" src="/intro.gif" alt="agent 记笔记、加密上链、你在手机上看" width="480" height="270" />
        </section>
        </>
      ) : (
        !ck ? (
          keyErr ? (
            <p className="err">解锁失败：{keyErr} <button onClick={unlock}>重试</button></p>
          ) : (
            <p className="muted">正在解锁…</p>
          )
        ) : pairReq ? (
          <Pair req={pairReq} owner={wallet!.address as Hex} ck={ck} send={send} onDone={() => setPairReq(null)} />
        ) : tab === 'records' ? (
          <Records owner={wallet!.address as Hex} send={send} open={filters} ck={ck} onSetup={() => setTab('keys')} />
        ) : (
          <Keys owner={wallet!.address as Hex} send={send} ck={ck} />
        )
      )}
      <footer><a href="/privacy.html">隐私说明</a> · <a href="https://github.com/inkstub-app">开源代码</a></footer>
    </main>
  )
}

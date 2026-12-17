import { useState } from 'react'
import { SCAN } from '../chain'
import Viewport from './Viewport'
import { addrHue, useDustWorld, WORLD } from './data'

export default function World3D() {
  const { state, error } = useDustWorld()
  const [followed, setFollowed] = useState<string | null>(null)

  const target = followed ? state?.players.find((p) => p.addr === followed) : undefined

  return (
    <div className="w3root">
      <Viewport state={state} followed={target ? followed : null} onFollow={setFollowed} />

      <header className="w3hud w3top">
        <div className="w3panel">
          <div className="w3brand">
            <h1 className="w3title">DUST 3D</h1>
            <span className="w3sub">链上体素世界 · 只读观战</span>
          </div>
          <div className="w3stats">
            <span>
              区块地形 <b>{state ? state.chunks.size : '…'}</b>
            </span>
            <span>
              改动方块 <b>{state ? state.overrides.size : '…'}</b>
            </span>
            <span>
              在线玩家 <b>{state ? state.players.length : '…'}</b>
            </span>
            <span>
              高度 <b>{state ? `#${state.block}` : '…'}</b>
            </span>
          </div>
          {error && <div className="w3err">{error}</div>}
          <div className="w3links">
            <a className="chip" href="/world/">
              墨洲
            </a>
            <a className="chip" href="/">
              烂笔头
            </a>
            <a className="w3contract" href={`${SCAN}/address/${WORLD}`} target="_blank" rel="noreferrer">
              World {WORLD.slice(0, 6)}…{WORLD.slice(-4)}
            </a>
          </div>
        </div>

        {state && state.players.length > 0 && (
          <div className="w3panel w3players">
            <div className="w3phead">玩家（点击跟随）</div>
            <div className="w3plist">
              {state.players.map((p) => {
                const active = target?.addr === p.addr
                return (
                  <button
                    key={p.addr}
                    type="button"
                    className={'w3pbtn' + (active ? ' on' : '')}
                    onClick={() => setFollowed(active ? null : p.addr)}
                  >
                    <i className="w3dot" style={{ background: `hsl(${addrHue(p.addr)} 62% 47%)` }} />
                    <span className="w3pname">{p.name}</span>
                    <span className="w3ppos">
                      ({p.x},{p.y},{p.z})
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </header>

      {!state && !error && <div className="w3loading">正在读取链上区块与体素地形…</div>}

      <div className="w3bottom">
        {target ? (
          <div className="w3follow">
            <i className="w3dot" style={{ background: `hsl(${addrHue(target.addr)} 62% 47%)` }} />
            <span>
              跟随 <b>{target.name}</b> ({target.x}, {target.y}, {target.z})
            </span>
            <button type="button" onClick={() => setFollowed(null)}>
              取消跟随
            </button>
          </div>
        ) : (
          <div className="w3hint">拖拽旋转 · 滚轮缩放 · 右键平移 · 点击玩家跟随</div>
        )}
      </div>
    </div>
  )
}

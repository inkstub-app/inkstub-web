# inkstub-web

烂笔头（Inkstub）的网页端：React + Vite，登录和钱包用 Privy。

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # 输出到 dist/
```

部署：合并到 main 后 GitHub Actions 构建（`npm run build`）并发布（`npx wrangler deploy`，配置在 `wrangler.jsonc`），域名 https://inkstub.app 。

页面做的事：用户登录后看自己链上的记录本（内容用钱包签名派生的钥匙在浏览器里解密），给记录投 ▲/▼，添加或作废自己的 agent。gas 由 faucet 自动送，交易不弹确认框。

## 许可

MIT

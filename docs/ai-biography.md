# AI 人物小傳（Issue #56／#58）

結算頁功能須同時具備 `VITE_AI_BIOGRAPHY=true` 與
`VITE_TURNSTILE_SITE_KEY=<public site key>` 才能呼叫服務；正式 gateway 另有 PLAY
開關及 canonical origin `https://play.larrykang.com` 限制。私密 Turnstile secret
或 gateway 憑證不得放在此專案。Preview／CI 使用 mock-only 公開值並攔截第三方請求。

結算優先讀取該虛構人生的本機快取；即使服務關閉也能重看快取。
未命中且功能已開放的新結算，背景執行 managed Turnstile；若需要互動驗證，即停止自動嘗試，
只允許玩家手動重試並操作驗證。逾時、網路錯誤、額度不足、服務暫停／降級皆不阻塞結算、分享或重開，
不自動重試、不自動查詢 status endpoint。重開歷史結算不自動送出請求。

## 資料邊界與快取

只送引擎生成的虛構姓名、種子、出生國（不符 ISO allowlist 映為 OTHER）、性別、出生年、死亡年齡、
已完成教育、最終財富相對五分位（未成年無成人排名時使用出生家庭五分位）及最多八個有遊戲證據的事件。
長壽由年齡 ≥85 推得；其餘必須存在模擬事件。研究所依既有模型映為 master's，不虛構博士學歷。
不支援的出生年／死亡年齡不強行截斷，不讀日記、墓誌銘、使用者帳戶或遍歷其他 localStorage。

標準化 payload（排除一次性驗證 token）雜湊為 `epochs.ai.biography.v1.<hash>`，沿用既有文字快取。
追思館另用本機指標，雜湊**確切的人生重播 recipe**（包含種子、選擇、已記錄的排名等），而不是只用種子，
連到同一個 v1 快取 key；不另存一份小傳、不變更存檔 schema。舊版 v1 快取尚無指標時，重開該匹配的結算頁
若確認快取存在，才建立指標；追思館不猜測、不為尋找快取重播或發送請求。
指標無效或快取已刪除就不顯示按鈕。快取不可寫仍可顯示當次成功結果。

五語介面；小傳由 gateway 產生繁體中文，僅以 `textContent` 呈現，不進 Markdown、HTML、分享圖片或重播連結。
不改引擎、亂數、結算或存檔。CSP 允許既有 gateway／Turnstile origin，以及 Cloudflare Insights script origin，
不手動注入 beacon；connect-src 不新增 analytics origin。

## 驗證

預設關閉：
```sh
pnpm build
pnpm exec playwright test tests/e2e/ai-biography.spec.ts
```

Mock 開啟（CI/Linux shell）：
```sh
VITE_AI_BIOGRAPHY=true VITE_TURNSTILE_SITE_KEY=mock-only-site-key pnpm build
E2E_AI_BIOGRAPHY=1 pnpm exec playwright test tests/e2e/ai-biography.spec.ts
```

獨立 CI job 不呼叫真實 gateway 或 Turnstile。正式旗標、真實 canonical origin、hostname、一次性 token、CSP
及額度須由獲 Larry 授權的發布流程獨立驗收；Dot 不啟用正式旗標、不自行部署。

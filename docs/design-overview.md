# 時代人生：遊戲設計與參數導覽

這頁是設計與數值的入口。表中的數字是目前版本的代表值，完整且即時的定義以 [共用參數 `params.ts`](../src/engine/params.ts) 和各運算模組為準。多數參數是開發設定，不是玩家可調整的選項。

## 一段人生怎麼運作

**選年代、遊玩節奏與出生條件 → 抽出背景、顯示出生證明 → 按年更新人生帳本 → 做抉擇、設定年度重心 → 人生結算。**

年度模擬會更新教育、職涯、健康、家庭以及收入、支出、投資與債務。存檔記錄種子、設定、經過年數和行動；相同引擎版本及資料下，以這些輸入重跑模擬。遊玩節奏只改真實時間的播放速度；玩家若做了不同選擇，例如改用自動抉擇，人生結果仍可能不同。

| 我想知道 | 從這裡查 |
| --- | --- |
| 首頁、出生證明、帳本與結算畫面 | [介面流程](../src/ui/app.ts)、[時間控制](../src/ui/logic/play.ts)、[存檔與回放資料](../src/storage/save.ts) |
| 為什麼抽到這個國家、年份或出生背景？ | [出生抽樣](../src/engine/demography/birth.ts)、[首頁機率口徑](../src/ui/logic/odds.ts)、[人口資料涵蓋](data-coverage.md) |
| 哪些事情會在每年發生？ | [年度更新與行動](../src/engine/life/sim.ts)、[抉擇與出現機率](../src/engine/life/choices.ts)、[事件資料池](../src/content/pool/content.json) |
| 為什麼健康、教育或家庭結果變了？ | [生命表](../src/engine/demography/lifeTable.ts)、[年度重心與健康倍率](../src/engine/life/focus.ts)、[教育與國別制度](../src/engine/life/institutions.ts) |
| 工資、職涯和家戶支出怎麼算？ | [職涯設計](careers-c0.md)、[職涯引擎](../src/engine/life/occupation.ts)、[職業資料](../src/content/occupations.json)、[家戶經濟](../src/engine/economy/household.ts) |
| 市場報酬、槓桿、借貸與買房怎麼算？ | [市場報酬](../src/engine/finance/returns.ts)、[投資／槓桿](../src/engine/finance/portfolio.ts)、[貸款規則](../src/engine/finance/credit.ts)、[買房試算](../src/engine/life/sim.ts) |
| 資料、補值及功能開關從哪來？ | [實際載入資料清單](../public/data/manifest.json)、[來源登錄](../pipeline/sources.json)、[資料補值](data-imputation.md)、[市場覆蓋](data-coverage-markets.md)、[功能開關](../src/config.ts) |

## 參數調整會影響什麼？

| 參數 | 目前值 | 變動效果與依據 |
| --- | --- | --- |
| `laborEntryAge` | 15 歲 | 從此年齡開始套用勞動參與與失業模型。參照 WDI 指標的 15 歲以上口徑，不是保證就業。 |
| `incomeToGdp` | 1.0 倍 | 人均 GDP（PPP）乘上它，作為個人平均收入的模型基準；個別薪資還受其他條件影響。是待找資料的遊戲假設。 |
| `consBase`、`consElastic` | 54%、0.12 | 典型收入者的核心消費從可支配所得 54% 起算，不含租金及子女費用；相對收入較高時，核心消費占比會降低。54% 曾用 OECD 財富資料校準，0.12 是設計假設，並非各國實測支出。見[財富校準](calibration-wealth.md)。 |
| `priceToIncome`、`ltv` | 5 倍、70% | 基準房價是模型全國平均收入的 5 倍；模型以房價 70% 算貸款額、30% 算頭期款，另檢查角色是否負擔得起。是遊戲假設，不代表當地法規或實際房價。 |
| `levK`、`levMaint` | 2 倍、25% | 前者改變槓桿部位的資產／淨值目標；後者用於年內低點的維持率檢查，淨值不足時可能被清算。是遊戲參數，非券商規則。 |
| `MINOR_RATE` | 38% | 沒有主要抉擇且進到次要抉擇抽樣時的第一道機率；還要檢查資格和事件權重，所以不是每年都有 38% 機率看到某一個事件。 |
| `healthHazard` | 健康每高 10 點，基礎倍率乘 0.94；以同齡預期健康為基準（舊規則為 70） | 有年度重心生效時，健康倍率從 15 歲起套用，基礎倍率限制在 0.75–1.35，再乘重心效果。它改變死亡風險而不是直接加減壽命；未滿 15 歲與未啟用重心不套用這個倍率。遊戲設計值。 |
| `DEFAULT_PACE_MIN`、`SPEEDS` | 預設 60 分鐘；可選約 30／60／90 分鐘及 1×／2×／4×／8×／12×／16× | 改變每個模擬年在現實中跑多久，不是人生難度或引擎平衡參數。 |

出生與生命表、經濟序列等來源資料和模擬結果不是同一件事。[資料清單](../public/data/manifest.json)記錄來源與授權；缺值、替代序列或未來路徑是**估計或模擬假設**，不是某年的觀測值，也不是現實預測。出生／死亡分布的校準另外見[人口校準報告](calibration-report.md)。

## 改數字後怎麼驗證？

- 規則與數值：`pnpm test`；介面與按鍵：先 `pnpm build`，再 `pnpm e2e`。
- 牽涉人口或財富分布時，先比較 `pnpm calibrate`、`pnpm calwealth` 的結果，再決定是否採用。
- 調整外部資料則跑 `pnpm data:validate` 和 `pnpm license-gate`。

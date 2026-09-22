# 0.4 服务端间接口引用口径与逐字段比对（2026-09-22）

> 数据来源：**脚本现读** `services/aicore/docs/openapi.yaml` v1.2.0 的 `x-external-interfaces.endpoints[]` 中 `path: /aicore/habit/summarize`（**不在 `paths`**，与服务端间接口的既有约定一致）。本表由程序生成，不是转述。

## 请求（requestBody，required = `accountId`, `periodStart`, `periodEnd`, `behaviorDailyAgg`）
| 字段 | 契约 |
|---|---|
| `accountId` | 必填 |
| `periodStart` | 必填 |
| `periodEnd` | 必填 |
| `sampleSource` | 可选 enum=BEHAVIOR/PURCHASE/MIXED |
| `windowDays` | 可选 |
| `minSampleCount` | 可选 |
| `behaviorDailyAgg` | 必填 |

`behaviorDailyAgg[]` 元素（required = `statDate`, `eventType`, `eventCount`）：
| 字段 | 契约 |
|---|---|
| `statDate` | 必填 |
| `eventType` | 必填 |
| `categoryCode` | 可选 |
| `eventCount` | 必填 |
| `dwellSeconds` | 可选 |
| `priceBand` | 可选 enum=LOW/MID/HIGH |
| `factorSnapshot` | 可选 |

## 响应 200（data，required = `accountId`, `habits`, `factors`, `sampleSource`, `computedAt`）
| 字段 | 契约 |
|---|---|
| `accountId` | 必填 |
| `habits` | 必填 |
| `factors` | 必填 |
| `isEmpty` | 可选 |
| `sampleSource` | 必填 enum=BEHAVIOR/PURCHASE/MIXED |
| `windowDays` | 可选 |
| `modelMeta` | 可选 |
| `computedAt` | 必填 |

`habits[]` 元素（required = `habitId`, `habitType`, `topicKey`, `weight`, `confidence`, `sampleCount`）：
| 字段 | 契约 |
|---|---|
| `habitId` | 必填 |
| `habitType` | 必填 enum=CATEGORY_PREF/PRICE_BAND/TIME_WINDOW/FREQUENCY/SUPPLIER_TRUST/CHANNEL |
| `topicKey` | 必填 |
| `topicLabel` | 可选 |
| `weight` | 必填 |
| `confidence` | 必填 |
| `sampleCount` | 必填 |
| `evidence` | 可选 |

`factors[]` 元素（required = `factorId`, `factorCode`, `weight`, `confidence`, `sampleCount`）：
| 字段 | 契约 |
|---|---|
| `factorId` | 必填 |
| `factorCode` | 必填 enum=PRICE/CREDIT/TRACE/REVIEW/DELIVERY/BRAND/PROMO/SPEC/FRESHNESS/CERT |
| `weight` | 必填 |
| `confidence` | 必填 |
| `sampleCount` | 必填 |
| `evidence` | 可选 |

## 与 `tasks.md` 10.1 摘要的差异（已就地补齐 / 登记）

- 10.1 的**出参**摘要漏了必填的 `accountId`（契约 required = `accountId`, `habits`, `factors`, `sampleSource`, `computedAt`） ⇒ 已在 10.1 补 `accountId`。
- 10.1 只列一级字段，未列 `habits[]` / `factors[]` 的**元素必填项** ⇒ 以本表为准（登记，不改任务措辞）。
- 契约出处已就地改为 **`x-external-interfaces` 附录**（原写「按 `openapi.yaml` v1.2.0」，会被读成在 `paths` 里）。

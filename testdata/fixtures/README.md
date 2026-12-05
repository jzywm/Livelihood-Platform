# 依赖替身与报文模板（tasks 3.3 / 3.6）

本目录只放「跑什么」的固定夹具；「怎么跑」在 `perf/` 与各子目录的 README。

| 路径 | 用途 | 消费方 |
| --- | --- | --- |
| `wiremock/` | 实名通道替身（`POST /realname/authorize`、`GET /realname/result/{bizId}`，固定 3ms） | 5.1 运行手册、4.2 四跳旅程 |
| `callback-template.json` | 实名回调报文模板（占位符由签名脚本实时填充） | `perf/sign-callback.mjs`、4.2 JMeter 计划 |

## callback-template.json

字段来源是 `services/acc/docs/openapi.yaml` 的 `x-external-interfaces` →
`POST /acc/realname/callback`（`required: [bizId, openId, name, idNo, pass, sign]`），
外加实现必需、契约内联未声明的 `timestamp` / `nonce`
（`services/acc/src/main/java/com/msz/acc/application/RealnameCallbackFlow.java` ①②：
`timestamp` 为 epoch 秒且落在 ±300s 窗口，`nonce` 长度 8–64）。

| 占位符 | 类型 | 由谁填充 |
| --- | --- | --- |
| `${bizId}` | string | `POST /acc/register` 返回的 `data.bizId` |
| `${openId}` | string | 通道回查结果（WireMock stub 的 `openId`） |
| `${name}` | string | 通道回查结果（实名姓名） |
| `${idNo}` | string | 通道回查结果（身份证号） |
| `${pass}` | boolean | 是否实名通过（正常路径 `true`） |
| `${signature}` | string | 实时 HMAC-SHA256 小写十六进制（64 字符） |
| `${timestamp}` | integer | 实时 epoch 秒（发送时刻） |
| `${nonce}` | string | 实时随机串，长度 8–64 |

模板里的占位符用引号包住，是为了让本文件本身是合法 JSON（可被静态校验、可被 `JSON.parse` 读取）；
`perf/sign-callback.mjs` 渲染时会把 `${pass}` 还原成布尔、`${timestamp}` 还原成数字，
其余占位符按字符串替换。**JSON 键序不代表签名顺序**：canonical 串固定为
`bizId|openId|name|idNo|pass|timestamp|nonce`（由 `RealnameCallbackFlow` 显式拼接），`sign` 字段不参与。

签名算法与校验口径不在本文件重复，见 `perf/sign-callback.mjs` 头部注释（唯一事实来源是
`HmacSignatureVerifier` + `RealnameCallbackFlow#canonicalPayload`）。
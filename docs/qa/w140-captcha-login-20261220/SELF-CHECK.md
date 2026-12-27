# W141 SELF-CHECK：证据自检记录

- 生成时间：2026-12-20T08:54:54.379Z
- 生成方式：`node selfcheck.mjs`（Node `crypto`）；本文件在生成哈希清单前写入。
- 范围：W141 01 登录组证据、截图、环境收尾状态、tasks 4.2 状态与 token 脱敏；不替验收官判验收。

## 1. test-answer 未调用

| 证据 JSON | testAnswerCalls | 请求数 | URL 命中 test-answer |
|---|---:|---:|---:|
| `docs/qa/w140-captcha-login-20261220/h5-captcha-phase.json` | 0 | 3 | 0 |
| `docs/qa/w140-captcha-login-20261220/h5-login-phase.json` | 0 | 10 | 0 |
| `docs/qa/w140-captcha-login-20261220/h5-login-result-summary.json` | 0 | 0 | 0 |
| `docs/qa/w140-captcha-login-20261220/h5-slider-summary.json` | 0 | 0 | 0 |
| `docs/qa/w140-captcha-login-20261220/mp-captcha-phase.json` | 0 | 2 | 0 |
| `docs/qa/w140-captcha-login-20261220/mp-login-phase.json` | 0 | 7 | 0 |
| `docs/qa/w140-captcha-login-20261220/mp-w138entry-captcha-phase.json` | 0 | 6 | 0 |
| `docs/qa/w140-captcha-login-20261220/mp-w138entry-login-phase.json` | 0 | 11 | 0 |
| `docs/qa/w140-captcha-login-20261220/w138entry-attempt1-failed/mp-w138entry-captcha-phase.json` | 0 | 6 | 0 |
| `docs/qa/w140-captcha-login-20261220/w138entry-attempt1-failed/mp-w138entry-login-phase.json` | 0 | 7 | 0 |

- 含 testAnswerCalls/testAnswerCallsThisPhase 的 JSON：10 个，全部为 0；requests 中 test-answer URL 命中 0。
- answerFromTestAnswer=true 的记录：0。

## 2. token 明文扫描

- 扫描文本文件 79 个（json/txt/md/log/mjs）。
- JWT 形态命中 0；Bearer + 长度≥16 令牌命中 0；ct_ 形态命中 0；token/Authorization/password 字段的明文值命中 0。
- 脱敏占位符出现 68 次（允许）；未发现明文 token。
- PNG 截图不做 OCR/文本扫描；截图索引用 SHA 校验完整性。

## 3. 截图

- official 15 张 + failedAttempt 5 张，共 20 张；存在性与 SHA/字节数核对通过 20 张。
- 截图目录内 W140-CAPTCHA*.png 未入索引：0；索引中不存在：0。
- 全部截图“未经人工目视核对”，见 `SCREENSHOTS.md` / `screenshots.json` 的 note。

## 4. tasks、环境与 W138 入口

- tasks.md 第 41 行仍为未勾 4.2：true；行内容：`- [ ] 4.2 八条主线逐条走查（登录、首页、一店一档、下单、订单与红黑榜、我的、AI 助手对话+推荐卡、商户 OCR 上传+识别结果），每条留截图与接口日志。AI 助手线须在 Network 面板看到 `/assist/chat`、`/assist/recommend` 实际请求；商户 OCR 线须看到 `/aicore/ocr`、`/aicore/ocr/uploads` 实际请求，且 `aicore` 以 `provider=mock` 起（`dev`/`test` 允许，`prod` 拒绝）。验证：八组证据齐全，H5 与微信开发者工具两端结论一致或差异已登记（AC-06、AC-15）。`
- 收尾状态（2026-12-20T08:48:35.711Z）：allServicesPidStartSame=true，服务条目 10（9 后端 + H5），DevTools 进程 0，9420 监听 0，18888 监听 0。
- H5：577772 B，SHA-256 0ee9b5fc88431e0c7092c471d5e9059d068af0660d92e02ed5767fda3c973998，HTTP {"status":200,"ok":true}。
- HEAD 97898e3847866a02b0d3211f9ff63089e9fba41f。
- W138 MP 原入口：登录页文本含“返回来路：/pages/mine/index”=true；requests-MP.json:18 同=true；requests-MP.json:27 route=pages/mine/index=true。

## 5. INDEX 引用文件

- 识别到引用文件 60 个；缺失 0。
- `SELF-CHECK.md` 由本脚本生成，生成清单时已存在并纳入；`INDEX.sha256` 与 `SHA256SUMS.txt` 为后续生成文件，不在本项存在性检查中，但生成后会被清单覆盖或校验。

## 6. 清单说明

- `selfcheck.mjs` 在本文件写完后生成 `INDEX.sha256` 和 `SHA256SUMS.txt`，再只读重算校验；校验结果只在终端输出并写入 W141 回执，不再写回本文件或任何被清单覆盖的文件。
- 因此本文件只记录证据自检，不内嵌清单哈希；清单条目数、自身 SHA 与 allMatch 以终端输出为准。

## 7. 自检失败项

- 无（证据、test-answer、token 扫描、截图、tasks、收尾状态、W138 入口与 INDEX 引用均通过）。

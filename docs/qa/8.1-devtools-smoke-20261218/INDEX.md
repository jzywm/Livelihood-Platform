# 8.1 微信开发者工具四路径冒烟 —— 归档索引（2026-12-18）

> **⚠ 2026-12-18 18:30 作废声明（总经理 #W98 裁定）：** 本目录全部证据取证于 12-18 14:40–15:18，**早于 #W107 对 ACC/PROD 的实例变更**（ACC 旧 PID 6608→新 8232、PROD 旧 PID 21144→新 20676）。因此本目录只作为**历史证据**保留：`openspec/changes/fix-miniprogram-uni-runtime/tasks.md` 的 8.1 已回退为 `[ ]`，须由验收官在 W107 之后的实例上复跑四条路径并回写；复跑通过前 P0 不归档、PRD34 3.x 不得改动 `apps/miniprogram`。不得据本目录宣称「当前通过」。

> **开发者工具通过 ≠ 真机通过。** 本目录证据只在 Windows 微信开发者工具 + 本机 9 个微服务全开的环境下取得，未连接真机。真机五项（软键盘、地图层级、tabBar、安全区、BUG-018）仍未验证。

- 变更：`openspec/changes/fix-miniprogram-uni-runtime`，任务 8.1（证据等级 1A）
- 取证时间：2026-12-18 14:40:06–14:41:20（Asia/Shanghai），四条路径一次通过、无重试
- 独立复核：验收官 #W97（2026-12-18 15:00–15:01 亲自复跑路径④，只打印结果、未覆盖证据文件）
- 结论：**有条件通过**。四条路径在「本机 9 后端全开 + 开发者工具」成立；不表述为「稳定通过」「真机通过」。

## 一、本目录文件

| 文件 | 说明 |
|---|---|
| `8.1-smoke.md` | 本次（12-18）冒烟报告正文，含 §0 结论表、§1 观察环境、§2 逐条取证、§3 历史阻断对照、§4 真机待验、§5 残余风险、§6 证据清单 |
| `8.1-smoke-20261217.md` | 12-17 旧报告，仅供对照（当时四路径未通过） |
| `gm-20261218-resmoke.json` | 四路径最终 JSON（`paths.path1..path4` 均 `pass=true`；路径① attempts=1、路径② rounds=1、路径④ rounds=1） |
| `gm-20261218-path1-login.png` | 路径①：未登录点「我的」→ 登录页，可见返回来路 `/pages/mine/index` |
| `gm-20261218-path2-after-login.png` | 路径②：登录后落地 `pages/mine/index` |
| `gm-20261218-path3-shops.png` | 路径③：找好店 |
| `gm-20261218-path3-rankings.png` | 路径③：红黑榜 |
| `gm-20261218-path3-mine.png` | 路径③：我的 |
| `gm-20261218-path3-assistant.png` | 路径③：助手 |
| `gm-20261218-path4-detail.png` | 路径④：`pages/shop/detail?merchantId=m_2001`，价目表 ¥28.00 / ¥18.00 / ¥12.00 |
| `gm-20261218-path4-back.png` | 路径④：`navigateBack` 后栈只剩 `pages/shops/index` |
| `gm-start-demo-prod.log` | 9 个后端健康输出（EXIT=0） |

## 二、验收官 #W97 的三项可签条件与本目录的对应

1. **证据另拷 `docs/qa`（`.tmp` 会被 gitignore）——已满足**：上表 12 个文件即从 `.tmp/fix-miniprogram-uni-runtime/` 拷入。
2. **保留「开发者工具通过 ≠ 真机通过」——已满足**：本文件首行、`8.1-smoke.md` 首行与 §4、`tasks.md` 8.1 证据行均保留该表述，真机五项单列待验。
3. **截图交有视觉能力的复核方目视，或补文本断言——以文本断言替代，并如实登记**：
   - 现有文本断言：`gm-20261218-resmoke.json` 的路由/栈/价目表字符串/`attempts`/`rounds` 断言，加上验收官两次独立复跑——15:00–15:01 路径④（价目表三项金额、栈 shops→detail、`navigateBack` 后栈剩 1 层）、15:16:05–15:16:24 与 15:18:29–15:18:52 路径②（登录前/提交后路由与栈、耗时 867ms/871ms、全链路 Network 全 200）。
   - **未能目视**：本团队在册模型（含产品经理 `deepseek-v4.1-flash-1017`）均不接受图像输入，`read_image` 实测报 `does not declare image input`；验收官亦同。故截图为**留存证据，未经目视核对**，不得在任何交付物中写成「截图已核对」。

## 三、必须一并阅读的边界（不得省略）

1. **路径②已由复核方独立复跑通过（#W99，2026-12-18 15:16:05–15:16:24、15:18:29–15:18:52 两次全新运行，未复用旧 JSON）**：清 storage 后先把入口 reLaunch 到 shops（同样被 guard 送去登录，`redirect=%2Fpages%2Fshops%2Findex`），再切「我的」→ 落到 `pages/login/index`，`options.redirect="%2Fpages%2Fmine%2Findex"` 仍为编码形态，页面文本「登录成功后将返回来路：/pages/mine/index」证明解码生效，栈只有 `["pages/login/index"]`；提交后落地 `pages/mine/index`、栈 `["pages/mine/index"]`、登录耗时 867ms/871ms；全量抓包 `/acc/captcha?type=IMAGE` 200×2 → `/acc/captcha/verify` 200 code=0 → `/acc/auth/miniprogram/login` 200 code=0 → `/cred/score/mine`、`/acc/wallet/summary`、`/acc/wallet/flows` 全 200，无 401/504；身份文本「我的信用分 仅本人可见 85」「基础合规 88 / 经营行为 80.5」「扣分明细 演示数据：一次超时未履约 3」。**但旧缺陷的运行时条件仍在**：三次探针 `typeof globalThis.URLSearchParams` 均为 `undefined`，redirect 是靠 `guard.ts` 的 fallback 解码生效，**不得写成「URLSearchParams 已可用」**。（此前登记的「路径②未由复核方独立复跑」已过期，按本行订正。）
2. **「部分卡片网络错误」未做逐卡巡检**：本项只覆盖 4 个入口与 shops 列表，该现象在本项缺证据。
3. **网关路由级超时仍为 1000ms**（`services/gateway/src/main/resources/application.yml`，acc/cred 等 5 条路由 metadata；报告中的 `response-timeout` 用词不准确）。12-17 与 12-18 早前曾出现 504/5002，本轮空载一次通过未触发；**属间歇性风险，配置未改**。
4. **真机五项未验**：软键盘、地图层级、tabBar、安全区、BUG-018。
5. **观察环境**：本机 9 个后端全开（acc 8080 / cred 8085 / prod 8086 / profile 8088 / aicore 8083 / assist 8082 / trade 8087 / delivery 8084 / gateway 8081），H5（5173）未构建——H5 不是 8.1 四条路径的依赖，但 3.x 仍受本项闸门外的其它条件约束。
6. **本项通过不等于该变更可归档**：真机五项与网关超时须单列待验或另开单。

## 四、历史阻断的解除依据（摘要，详见 `8.1-smoke.md` §3）

- `URLSearchParams is not defined`：`packages/api-client/src/request.ts` 的 `buildQuery` 改为字符串拼接，产物 `app.js` 命中 0。
- `redirect` 未解码导致登录不回「我的」：`guard.ts` 增加容错解码，路径②落地 `pages/mine/index`。
- 价目表 `price` 类型冲突：CRED 契约/实现/测试对齐 string，小程序 `formatMoney` 兼容字符串。
- CRED 种子解密：演示种子 TEST_KEY 为递增字节 0x01–0x20，按该值注入 `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY`（密钥只在环境变量，不入库不入报告）。
- 验证码图片缺失：OBS-001 / P-40 既有登记，本地以 `ACC_CAPTCHA_TEST_MODE=true` 取测试答案，不属本项缺陷。

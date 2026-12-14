# Tasks

> 口径：先收敛环境与证据落点，再按「小程序 → PC → 回写」推进；每完成一组立即回写对应文档，不把结论攒到最后。
> 结论只取四档：`已联调` / `自动化通过（未联调）` / `被缺口阻塞（P-xx）` / `需真机补`。

## 1. 收敛与环境

- [x] 1.1 把当前工作区（含订单详情抽屉、物流地图、P-09 距离字段等）收敛为一次提交，并记录 commit 短号；验证：`git status --short` 为空，`git log --oneline -1` 即本次提交。
- [x] 1.2 按 `docs/standards/06-环境搭建与本地运行.md` §3.5 起依赖与服务：确认 3307 / 6379 监听，依次起 ACC（`ACC_DB_URL` 指向 3307 的 `acc`、`ACC_REDIS_HOST=localhost`、`ACC_SESSION_STORE=redis`）、CRED、PROD、TRADE、DELIVERY、PROFILE、GATEWAY，再按各自 README 起 ASSIST（`ASSIST_PORT=8082`）与 AICORE（8083）；验证：8080 `/acc/captcha` 回 `code=0`，8085 / 8086 / 8087 的 `/health` 为 200，8081 `/gateway/health` 为 200，8082 / 8083 探活可连；任何一项起不来即停下并登记原因，不跳过。
- [x] 1.3 生成并导入 ACC 种子账户（`node scripts/seed-acc-account.mjs 13800001111 1001 > seed.sql` → 3307 的 `acc` 库），走通「取验证码 → `POST /acc/captcha/verify` → `POST /acc/auth/miniprogram/login`」；验证：登录返回 `code=0` 且响应体含 `accessToken` / `refreshToken`（只记字段存在，不抄令牌值），验证码答案只从 Redis 读取、不写进任何文件。
- [ ] 1.4 建立小程序联调构建：新建 `apps/miniprogram/.env.local`（`VITE_API_BASE_URL=http://localhost:8081/api/v1`、`VITE_MP_DEMO_ENABLED=`），执行 `pnpm --filter @minsheng/miniprogram build:mp-weixin`，用微信开发者工具导入 `apps/miniprogram/dist/build/mp-weixin`（测试号 + 勾「不校验合法域名」）；验证：首页可渲染，任意请求 URL 命中 `localhost:8081/api/v1`，`.env.local` 不在 `git status` 中。
      - 保持未勾（2026-12-14 复核，`close-backlog-and-fix-cred-subject-id` 任务 2.4）：阻塞原因 = **微信开发者工具内动作未完成**，与本文件 `:16` 的执行说明一致——工具自动化只能连到 `currentPage` / `systemInfo`，`page.$$('text')` 60s 超时，故 2.1–2.4/2.6 走 HTTP 等价复现。证据缺口 = 工具内「首页渲染 + 请求 URL 命中 localhost:8081」的实测截图/日志；解除条件 = 在微信开发者工具内导入 `dist/build/mp-weixin` 并完成一次真实渲染点验。
- [x] 1.5 新建 `docs/frontend/端到端验收手册.md`：写入服务/端口/必需 env 矩阵、种子账户与验证码取值、工具导入步骤、四档结论定义、逐页与逐端点记录模板；验证：手册中的命令按原文逐条可执行（至少 ACC 探活、种子导入、小程序构建三条复跑通过）。

## 2. 小程序联调（6.1–6.3 + 逐页 + 人工项）

> 执行说明（2026-12-05）：2.1–2.4、2.6 的**证据渠道为 HTTP 等价复现 + 单测**，非微信开发者工具内点击——工具自动化只连到 `currentPage`/`systemInfo`，`page.$$('text')` 60s 超时；UI 结论已在 `apps/miniprogram/docs/04-逐页点验清单.md` §七 与 `05-交付记录.md` 显式标注，未写成「工具内点验」。1.4 与 2.5 因工具内动作未完成，保持未勾。

- [x] 2.1 执行 6.1 登录链路（P-01）：工具内完成验证码 → 登录 → 回到原目标页；同一票据二次提交被拒（401 + 2001）；失败后重新取码可再次登录；验证：三条观察写入 `apps/miniprogram/docs/04-逐页点验清单.md` P-01 行，结论取四档之一。
- [x] 2.2 执行 6.2 交易链路：P-10 详情 → P-12 下单（收货三项必填 + 幂等键）→ 模拟支付 → P-13 列表 / 取消 / 确认收货 → P-14 评价；验证：一条订单走完状态机，每步记录 HTTP 状态 + 业务码 + 页面状态；P-10 的 SKU 区与评价区若 404，按「被缺口阻塞」分区记录，不整页判红。
- [x] 2.3 执行 6.3 秒杀两步：P-11 扣库存取凭证 → P-12 以凭证建单；构造建单失败后重试，确认只重建单、不重复扣减；验证：观察记录写入 04 清单 P-11 / P-12 行，且与 `use-seckill.spec.ts` 的断言口径一致。
- [x] 2.4 完成 14 页逐页点验：按 `apps/miniprogram/docs/04-逐页点验清单.md` §二 逐行执行进入方式与观察点，原地改写结论（四档），并同步 §一 的分布统计；验证：14 行均有日期与证据，分布与本轮实际一致，无一行写「全部通过」。
- [ ] 2.5 完成 8 项人工点验：工具内可完成的 5 项（断网入口、验证码展示与重取、OCR 选图上传、模拟支付标注、页面栈前进/返回）当场做完并记录；软键盘与真机地图 2 项标注「需真机补」；评价回显 1 项按 PRD-5 缺口登记 P 编号；验证：§四 每项有状态与证据，未做项保持未完成，不勾成通过。
      - 保持未勾（2026-12-14 复核，`close-backlog-and-fix-cred-subject-id` 任务 2.4）：阻塞原因 = **8 项人工点验需真机 / 微信工具**（软键盘与真机地图 2 项标注「需真机补」；工具内 5 项因自动化超时未做；评价回显按 PRD-5 挂 P-53 已落地但页面未复跑）。证据缺口 = §四 每项的状态与证据；解除条件 = 真机 + 微信开发者工具内逐项点验并记录证据。
- [x] 2.6 P-09 增量点验：物流页在配送中显示「距收货地址 x.x km · 预计 x 分钟（直线估算）」，轮询换坐标后距离与 ETA 变化，送达 / `422 + 3007` 后收货点 marker、连线、距离文案消失且只留已绘轨迹；验证：三种状态各一条记录，文案标注「直线估算 / 不落库」，不写成实时路网距离。

## 3. PC 联调（13 页 36 行）

- [x] 3.1 把 PC 切到真网关：`apps/pc/.env.local` 的 `VITE_MSW_ENABLED=false`，重启 dev server；验证：Network 面板请求为同源 `/api/v1/...`，不再出现 `[msw]` 日志，且 `/acc/me` 等 bypass 端点返回真实响应。
- [x] 3.2 逐条记录经营端 19 行（`docs/frontend/联调切换清单.md` §4.1）：每条补「实测日期 / HTTP 状态 / 业务码 / 结论」；`GET /prod/items/{itemId}/skus` 保持「仍走联调通道」并挂 PRD-4 的 P 编号；验证：19 行全部有实测列，无一行凭推测填写。
- [x] 3.3 逐条记录监管端 6 行（§4.2）：档案核验、资金审计 / 对账、信用总览两次并发、红黑榜只读；验证：6 行均有实测记录，跨页并发聚合（CRED-2 + 逐主体 CRED-12）符合页面口径。
- [x] 3.4 逐条记录公共 11 行（§4.3）：登录 3 个端点、助手 7 个 operation、异常页 1 行无接口占位；验证：11 行均有记录，助手部分覆盖 SSE 与 JSON 回退的实际路径，异常页注明「不取数」。
- [x] 3.5 记录 PC 页面级行为：订单处理页新增的详情抽屉与时间轴（`OrderDetailDrawer`）按单请求、非买家 403 + 2002 的提示；秒杀页「服务端尚未实现」提交说明与不发写请求；工作台证照卡在无 merchantId 时的降级；档案保存的 `Idempotency-Key` 是否被服务端接受；验证：四条各一条观察记录，阻塞项带 P 编号，不把降级写成通过。

## 4. 缺口登记与文档回写

- [x] 4.1 在 `docs/联调口径/pending.md` 新增本轮缺口条目（至少覆盖 PRD-4 SKU、PRD-5 评价聚合、P-42 OCR upload/adopt、秒杀活动写端点、ACC-9 无 merchantId、CRED-5/7 幂等头未落契约），每条写阻塞页面 / 端点、默认取值与校验命令；验证：编号唯一且不复用已废弃号，`docs/联调口径/README.md` 索引与 `changelog.md` 同步，`node scripts/check-doc-consistency.mjs` exit 0。
- [x] 4.2 更新 `apps/miniprogram/docs/05-交付记录.md`：6.1 / 6.2 / 6.3 状态、8 项人工结论、四条后端未实现项（P-40 / P-41 / P-42 / P-44）的现状；验证：§四「仍未通过项」与本轮实测一致，删除所有「未联调」过期表述或改为带证据的新结论。
- [x] 4.3 在 `BASELINE.md` 新增本轮验收小节：日期、环境（OS / Node / JDK / Docker 依赖端口）、服务探活结果、两端结论计数（已联调 / 阻塞 / 需真机）、门禁退出码；验证：小节内每条数字都可从本节记录反查，未执行项标注「未执行」而不是省略。
- [x] 4.4 修正过时口径：根 `README.md` 的「6 个 pageId 有真实组件」「小程序仅脚手架」、`BASELINE.md` 的旧用例数（1533）按当前实测改写或标注来源日期；验证：`Select-String` 检索上述旧表述 0 命中（或仅剩「历史来源」标注），`node scripts/check-doc-consistency.mjs` exit 0。

## 5. 收口

- [x] 5.1 跑校验与门禁：`openspec validate verify-frontend-e2e-acceptance --strict`、`node scripts/check-doc-consistency.mjs`、`node scripts/check-doc-contract-status.mjs`、`git diff --check` 全部 exit 0；验证：逐条记录命令与退出码。
- [x] 5.2 结论复核：确认无「工具内写成真机」「阻塞写成通过」「推测写成实测」；验证：逐行抽查 04 与联调清单的结论列，列出仍未收口项及归属（本端 / 后端 / 真机）。
- [x] 5.3 在 `AI_DEV_LOG/` 当日文件记录本轮产出物与验证证据（环境矩阵、两端结论计数、缺口编号）；验证：文件存在且含四要素（需求/动作/产出物/验证），索引 `AI_DEV_LOG/README.md` 同步。

## Workflow follow-up

- 归档前确认 `skip_specs: true` 生效、无主 spec 需合并；`openspec validate --all --strict` 全绿。
- 本轮登记的缺口（PRD-4 / PRD-5 / P-42 / 秒杀写 / merchantId / CRED 幂等）由归属会话另开实现变更承接，本变更不修复。
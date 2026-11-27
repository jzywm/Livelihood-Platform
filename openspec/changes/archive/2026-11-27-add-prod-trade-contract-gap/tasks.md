# Tasks

## 1. PROD 秒杀契约

- [x] 1.1 在 `services/prod/docs/openapi.yaml` 补 `GET /prod/seckill/activities`、`GET /prod/seckill/activities/{actId}`、`POST /prod/seckill/activities/{actId}/order` 三个 operation 与所需 schema（复用 `MarketItem`）；验证：YAML 可被现有契约工具解析，路径与既有风格一致
- [x] 1.2 在 schema 描述中写明「活动库存独立分配」（D22）与限购语义；验证：描述文本可检索到该口径

## 2. TRADE 订单操作契约

- [x] 2.1 补 `POST /trade/orders/{orderId}/cancel`（未支付可取消，触发库存回补）；验证：operation 与 `OrderView` 引用关系正确
- [x] 2.2 补 `GET /trade/orders/{orderId}/events`（状态时间轴，含 `actorRole`）；验证：返回 schema 含事件列表与时间字段

## 3. 生成物与门禁

- [x] 3.1 重生成 `packages/api-client/src/generated/{prod,trade}.d.ts` 与端点函数；验证：`pnpm typecheck` 通过，新增函数可从 `@minsheng/api-client` 导入
- [x] 3.2 跑契约漂移与手写类型守卫；验证：`check-contract-drift` 与 `check-handwritten-api-types` 均 exit 0（按 design D5 口径执行：两条门禁基线本身为红，验收标准为「相比基线零新增」——drift 11→8 行且残留全属 delivery、handwritten 仍仅基线 1 处 `apps/pc/src/routes/registry.gate.test.ts:182`）

## 4. 文档同步

- [x] 4.1 回写 `docs/api/04-接口文档.md` §八/§九的状态列（「本期新增（契约无）」→「契约已定」，原文写 §六 系误记）；验证：文档一致性脚本 PASS（`check-doc-consistency` exit 0；5 行状态列 + 两处导语接口数 16/18 已同步）
- [x] 4.2 检查 `Pending`/契约风险登记是否需要更新；验证：`docs/联调口径/` 中无与新契约冲突的条目（P-02 金额、P-15 ACC role、C-12 MQ eventId、C-13 评分事件逐条判定不冲突；跨服务凭证握手缺口记入 design Open Questions）
- [x] 4.3（本轮补检 D7）新增 `scripts/check-doc-contract-status.mjs`，机械校验 `04-接口文档.md` 状态列与各服务 `openapi.yaml` operation 集合双向一致；验证：脚本 exit 0、`--self-test` 12/12、`--root` 夹具能跑出 FAIL（STALE / MISSING-CONTRACT / 流式 path 结构错误）

## 5. 秒杀凭证握手（D8，2026-11-22 追加）

- [x] 5.1 在 `services/trade/docs/openapi.yaml` 的 `OrderCreateRequest` 增**可选** `seckillVoucher`（string ≤64；PRD-8 → D8 握手；校验失败按 3007，HTTP 422 已在 `POST /trade/orders` 的 responses 显式声明），并在 PROD 秒杀下单 description 点名该字段；重派生 apifox 与 d.ts；验证：`regen-apifox prod|trade` 均 MATCH、`pnpm typecheck` exit 0、api-client 46 tests 绿、两条门禁零新增
- [x] 5.2（D9）新增 `.gitattributes`，对派生契约产物（`services/*/docs/openapi.apifox.json`、`packages/api-client/src/generated/*.d.ts`）强制 `text eol=lf`；验证：`git check-attr eol` 返回 `lf`、`regen-apifox prod|trade` 仍 `MATCH`、临时仓库在 `autocrlf=true` 下重建工作区后被覆盖文件仍为 LF（对照文件为 CRLF）
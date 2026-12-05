# Tasks

## 1. 前置与月表

- [ ] 1.1 新增 `V5__trade_month_tables_202612.sql`：`order_202612 LIKE order_202611`、`escrow_202612 LIKE escrow_202611`，文件头登记季度前滚动作；验证：`mvn -q -pl services/trade -am test -Dtest=FlywayMigrationTest`
- [ ] 1.2 确认前置变更的产出可用：人机验证测试开关、实名 WireMock、acc 四张月表均已就绪；验证：用 1 个账号跑通「注册 → 回调 → 登录 → 查流水」四跳

## 2. 数据蓝图与生成器（A 层：基础档案）

- [ ] 2.1 编写 `testdata/schema/README.md`：100 张表逐表登记「所属层（A/B/C）、目标行数、生成方式、是否允许为空」；验证：表数与迁移文件实际表数一致（acc 23 / cred 8 / prod 18 / trade 8 / delivery 4 / profile 33 / aicore 6）
- [ ] 2.2 编写参考数据生成器：`merchant` 200、`item` 200、`supplier_binding` 20、`seckill_activity` 5、`seckill_sku` 50、`person` 10k、`certificate` 10k、`credit_score` 10k、`redblack` 500、`price_list`/`commitment` 各 200；验证：各表行数达标，且 `item.merchantId`、`seckill_sku.activityId` 均可反查到父记录
- [ ] 2.3 生成或复用 10k 测试账号，并为商户/监管/运营/骑手四类角色各造最小档案；验证：四类角色各取一个账号能通过鉴权并访问对应接口
- [ ] 2.4 生成资产层数据：`wallet_binding` 10k、`wallet_flow_*` 200k（分摊到 18 张月表）、`favorite_*` 20k；验证：行数达标、跨月查询可返回、分页深翻不超时

## 3. 业务流与边缘状态（B/C 层）

- [ ] 3.1 生成历史订单终态：`order_*` 5k（仅「已支付」「已完成」两种状态）、`escrow_*` 5k、`order_event` 20k、`trade_review` 2k；验证：订单详情接口可读、事件序列自洽、无中间态伪造
- [ ] 3.2 生成配送域数据：`delivery_order` 3k、`delivery_order_event` 15k、`delivery_track` 30k、`delivery_track_anchor` 60k；验证：运单详情与轨迹分段接口可读，`delivery_order.orderId` 均能在 `order_*` 中反查到
- [ ] 3.3 生成画像与 AI 数据：`profile` 10k、`behavior_event_*` 50k、`behavior_daily_agg_*` 10k、`profile_habit` 10k、`profile_habit_factor` 50k、aicore 六表各 1k；验证：画像与习惯接口可读，聚合表与事件表日期口径一致
- [ ] 3.4 生成边缘状态各 1–2 条：争议、退款、厨房异常、视觉复核、红黑榜申诉；验证：对应查询接口返回非空且不抛异常
- [ ] 3.5 扩展 `testdata/reset/reset-testdata.sql` 到全域名：按测试标识清理六库数据，不使用 `TRUNCATE`；验证：连续执行两次后各表回到基线行数，且非测试数据未被删除

## 4. 编排与替身

- [ ] 4.1 编写 7 服务启动脚本：显式堆参数（gateway `-Xmx256m`、业务 `-Xmx384m`）、端口与库连接、按依赖顺序启动并轮询健康检查；验证：一条命令拉起全部服务，未就绪时脚本以非零码退出
- [ ] 4.2 启动四个替身（实名 / 支付 / LLM / OSS）并纳入同一编排，固定 1–5ms 延迟；验证：每个替身端点 `curl` 返回 200，且响应时间稳定在个位数毫秒
- [ ] 4.3 配置 MySQL 运行参数：`innodb_buffer_pool_size=768M`、`max_connections=200`，并在启动脚本中加入「可用内存低于 3G 则中止」的门槛检查；验证：参数生效（`SHOW VARIABLES`），内存不足时脚本拒绝启动

## 5. 20 分钟剧本

- [ ] 5.1 实现四段结构（爬坡 2min / 平台 14min / 秒杀 2min / 收尾 2min）与七类流量配比，目标均值 170 请求/秒；验证：单轮实际速率曲线落在 170±10%，四段分界清晰
- [ ] 5.2 实现秒杀 burst：第 8–10 分钟峰值 50/s，段内常规下单降至 10/s，活动库存 2000；验证：该段成功单数不超过库存，售罄后返回稳定业务码
- [ ] 5.3 准备五类角色的令牌池并参数化到各流量分支；验证：四类非消费者角色各自的请求全部命中对应接口且无 403
- [ ] 5.4 配置断言与分项统计：段级 P95、429 计数、秒杀售罄码占比、服务级错误率；验证：HTML 报告中四段与服务维度可独立查看

## 6. 校验与报告

- [ ] 6.1 编写数据校验脚本：行数核对、1% 跨服务引用抽样（`order.itemId`、`delivery.orderId`、`escrow.orderId`）、秒杀对账（`sold` = 成功单数 ≤ 库存）；验证：人为制造一条悬空引用时脚本必须报错
- [ ] 6.2 编写报告模板：首页三段声明（本机冒烟 / 数据全内存 / 秒杀单列）、四段指标表、七类流量分项、未覆盖接口清单；验证：用一轮真实结果填满且无空项
- [ ] 6.3 编写 20 分钟剧本运行手册：前置、启动顺序、执行命令、重置与归档；验证：按手册在干净环境从零跑通一轮

## 7. 集成验收

- [ ] 7.1 执行一轮完整 20 分钟剧本，按判据核对：四段速率、服务级错误率、429 占比、连接池 pending、GC、秒杀库存守恒、数据一致性；验证：数据与报告同时归档
- [ ] 7.2 重置后重跑第二轮，验证可复现；验证：两轮量级一致，且重置未残留测试数据

## Workflow follow-up

- 归档前运行 `openspec validate --strict` 并确认全绿。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（产出物 + 验证证据）。
- 第二轮加入 `aicore`/`assist` 前，先实测内存是否仍有余量。
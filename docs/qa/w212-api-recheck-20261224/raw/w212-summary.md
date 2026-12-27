# W212 G1 剩余 8 项 API 级取证记录

- 生成时刻：2026-12-24T13:27:55.014+08:00
- 范围：API 级取证；页面级未做（本轮红线禁开微信开发者工具）
- 说明：每项均为 API 级；页面级一律「未做（本轮红线禁开微信开发者工具）」。首轮 504/5002 的记录同时保留首轮原文；MP-23/24 的 13:08 首轮熔断记录保留在「首轮熔断记录」中，13:19–13:20 熔断恢复后的补跑结果作为最终业务结果。
- 补跑：.tmp/w190/w212-delivery-retry.mjs（2026-12-24T13:19:57.632+08:00 ~ 2026-12-24T13:20:16.940+08:00），汇总 .tmp/w190/logs/w212-delivery-retry-summary.json

## MP-05 红黑榜列表（RED/MERCHANT）

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过
- 请求：`GET /cred/redblack?type=MERCHANT&listType=RED&page=1&pageSize=20`｜HTTP 200｜code 0｜traceId 9b6b28c2-003c-440e-9e6e-6188a4cede1d｜抓取 2026-12-24T13:08:02.227+08:00
  - 原始响应：.tmp/w190/logs/w212-mp05-redblack-p1.json
- 请求：`GET /cred/redblack?type=MERCHANT&listType=RED&page=2&pageSize=20`｜HTTP 200｜code 0｜traceId fdffa36b-c21f-45de-aabf-3393283224dc｜抓取 2026-12-24T13:08:03.509+08:00
  - 原始响应：.tmp/w190/logs/w212-mp05-redblack-p2.json
- 断言 PASS：首屏 HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：首屏 total=21（预期 `21`，实测 `21`）
- 断言 PASS：首屏 20 条（预期 `20`，实测 `20`）
- 断言 PASS：第 2 页 HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：第 2 页 total=21（预期 `21`，实测 `21`）
- 断言 PASS：第 2 页 1 条（预期 `1`，实测 `1`）
- 断言 PASS：name 字段 21 条均为非空原文（已原样存入 summary.names 与原始响应）（预期 `21 条非空字符串`，实测 `{"count":21,"nonEmpty":21}`）
- name 原文（21 条，按响应顺序）：演*****鲜、演*****馆、演******店、演*****油、演*****馆、W190-演示商户16、W190-演示商户15、W190-演示商户14、W190-演示商户13、W190-演示商户12、W190-演示商户11、W190-演示商户10、W190-演示商户09、W190-演示商户08、W190-演示商户07、W190-演示商户06、W190-演示商户05、W190-演示商户04、W190-演示商户03、W190-演示商户02、W190-演示商户01
- 说明：抓取时刻 2026-12-24T13:08:02.227+08:00；下一次红黑榜刷新 2026-12-25 02:00（+08）会脱敏覆写 name，并可能带来 reason/effective_at 排序漂移。
- 说明：筛选口径：listType=RED&type=MERCHANT（PLAN 判据要求红榜 MERCHANT 21 条；库内另有 PERSON 1 条，不筛选 total=22 仅作对照，不计入判定）。

## MP-08 我的钱包流水

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过
- 请求：`GET /acc/wallet/flows?page=1&pageSize=20`｜HTTP 200｜code 0｜traceId def3c200-bfe6-4b73-ab46-e1a90161e652｜抓取 2026-12-24T13:08:03.924+08:00
  - 原始响应：.tmp/w190/logs/w212-mp08-wallet-p1.json
- 请求：`GET /acc/wallet/flows?page=2&pageSize=20`｜HTTP 200｜code 0｜traceId ed536108-42a4-4f78-86c3-f22adaff7638｜抓取 2026-12-24T13:08:04.924+08:00
  - 原始响应：.tmp/w190/logs/w212-mp08-wallet-p2.json
- 断言 PASS：首屏 HTTP 200 且 code=0 且非空列表（预期 `HTTP 200/code 0/非空`，实测 `HTTP 200/code 0/len 20`）
- 断言 PASS：首屏 total=21（预期 `21`，实测 `21`）
- 断言 PASS：首屏 20 条（预期 `20`，实测 `20`）
- 断言 PASS：第 2 页 HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：第 2 页 total=21（预期 `21`，实测 `21`）
- 断言 PASS：第 2 页 1 条（预期 `1`，实测 `1`）
- 说明：该接口无 404+3006 分支，PLAN 明确标「不适用」；未以 200 空列表冒充。

## MP-37 订单加载更多

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过
- 请求：`GET /trade/orders?page=1&pageSize=20`｜HTTP 200｜code 0｜traceId c5fa0a42-e627-4e39-9959-c2d64e028413｜抓取 2026-12-24T13:08:05.430+08:00
  - 原始响应：.tmp/w190/logs/w212-mp37-orders-p1.json
- 请求：`GET /trade/orders?page=2&pageSize=20`｜HTTP 200｜code 0｜traceId 74324e45-a5ed-4d5d-8811-29dce03703e6｜抓取 2026-12-24T13:08:08.341+08:00
  - 原始响应：.tmp/w190/logs/w212-mp37-orders-p2.json
- 断言 PASS：首屏 HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：首屏 20 条（预期 `20`，实测 `20`）
- 断言 PASS：第 2 页 HTTP 200 且 code=0（加载成功）（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：total>=21（预期 `>=21`，实测 `24`）
- 断言 PASS：第 2 页 total 与首屏一致（预期 `24`，实测 `24`）
- 说明：以 1001（CONSUMER，买家视角）实测；total 以响应为准。
- 说明：首屏 total=24，第 2 页条数=4。

## MP-04 找好店商户目录

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过
- 请求：`GET /cred/merchants?page=1&pageSize=20`｜HTTP 200｜code 0｜traceId af7f22e5-82e7-4cea-a5a2-61b7ecb5806e｜抓取 2026-12-24T13:08:08.920+08:00
  - 原始响应：.tmp/w190/logs/w212-mp04-merchants-p1.json
- 请求：`GET /cred/merchants?page=2&pageSize=20`｜HTTP 200｜code 0｜traceId da6d000f-c1c8-4b1c-aed5-bd9bd9b267e1｜抓取 2026-12-24T13:08:09.237+08:00
  - 原始响应：.tmp/w190/logs/w212-mp04-merchants-p2.json
- 断言 PASS：首屏 HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：首屏 total=24（预期 `24`，实测 `24`）
- 断言 PASS：首屏 20 条（预期 `20`，实测 `20`）
- 断言 PASS：第 2 页 HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：第 2 页 total=24（预期 `24`，实测 `24`）
- 断言 PASS：第 2 页 4 条（预期 `4`，实测 `4`）

## MP-23 物流轨迹 track（D- / O- / 无参）

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过（D-301 track 首轮 504 两次后第 3 次重试 200/code 0；O- track 首轮 3 次 HTTP 503/code 5002 熔断阻挡、13:20 熔断恢复后补跑取得 404/code 3006；无参请求 404/code 3006 走不通）
- 请求：`GET /delivery/orders/D-W190-2026122301/track`｜HTTP 200｜code 0｜traceId f4fd1cb9-c7b6-4f03-8a67-b18bb03fb911｜抓取 2026-12-24T13:08:11.837+08:00
  - 尝试序列：HTTP 504/code 5002（2026-12-24T13:08:09.433+08:00） → HTTP 504/code 5002（2026-12-24T13:08:10.714+08:00） → HTTP 200/code 0（2026-12-24T13:08:11.837+08:00）
  - 重试说明：首轮 504，重试 200（code 0；首轮原文见 attempt 文件）
  - 原始响应：.tmp/w190/logs/w212-mp23-track-D301.json
  - 首轮/中间尝试原文：.tmp/w190/logs/w212-mp23-track-D301.attempt1.json、.tmp/w190/logs/w212-mp23-track-D301.attempt2.json
- 请求：`GET /delivery/orders/D-W190-2026122302/track`｜HTTP 200｜code 0｜traceId 9c6af6e7-3a54-41fa-904a-eaf47179c56d｜抓取 2026-12-24T13:08:12.216+08:00
  - 原始响应：.tmp/w190/logs/w212-mp23-track-D302.json
- 请求：`GET /delivery/orders//track`｜HTTP 404｜code 3006｜message 对象不存在｜traceId 04642cf9-718d-46a1-87be-6a0bc22067cf｜抓取 2026-12-24T13:08:12.543+08:00
  - 原始响应：.tmp/w190/logs/w212-mp23-noparam-track.json
- 请求：`GET /delivery/orders/O-W190-2026122301/track`｜HTTP 404｜code 3006｜message 对象不存在｜traceId 287901e1-b99d-4e08-9334-bbcca1c2864d｜抓取 2026-12-24T13:20:12.625+08:00
  - 重试说明：首轮 3 次均 HTTP 503/code 5002（熔断阻挡，非业务结果）；13:19–13:20 熔断恢复后补跑，当次取得 HTTP 404/code 3006
  - 最终 data：null
  - 原始响应：.tmp/w190/logs/w212-retry-mp23-track-O301.json
  - 首轮熔断记录（13:08，不作为最终业务结果；网关 deliveryCircuitBreaker 熔断阻挡（3 次尝试均 HTTP 503/code 5002，非业务结果））
    - 首轮尝试序列：HTTP 503/code 5002（2026-12-24T13:08:12.616+08:00） → HTTP 503/code 5002（2026-12-24T13:08:12.640+08:00） → HTTP 503/code 5002（2026-12-24T13:08:12.731+08:00）
    - 首轮原文：.tmp/w190/logs/w212-mp23-track-O301.json、.tmp/w190/logs/w212-mp23-track-O301.attempt1.json、.tmp/w190/logs/w212-mp23-track-O301.attempt2.json
- 断言 PASS：D-W190-2026122301（DELIVERING）track HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：无参请求走不通（非 200 业务成功）（预期 `非 200 业务成功`，实测 `HTTP 404/code 3006（message=对象不存在）`）
- 断言 PASS：O- 请求 404+3006（首轮熔断恢复后补跑）（预期 `HTTP 404/code 3006`，实测 `HTTP 404/code 3006`）
- 说明：补充观察（不作 MP-23 通过判据）：CANCELLED 单 D-W190-2026122302 track 实测 HTTP 200/code 0，原始响应见 .tmp/w190/logs/w212-mp23-track-D302.json。
- 说明：无参请求实测 HTTP 404/code 3006、message=对象不存在；响应来自业务层、并非 200 业务成功（网关可能把 // 折叠为单斜杠，使 track 被当作 orderId）。按 PLAN 记「走不通」，不伪造 200。
- 说明：13:08 首轮取证：D-301 track 前两次 HTTP 504/code 5002、第 3 次 HTTP 200/code 0；随后 O- track 与 3 条 MP-24 请求被网关 deliveryCircuitBreaker 以 HTTP 503/code 5002 快速挡回（TIME_BASED 10s 窗口、最小 4 次调用、失败率阈值 50%、打开 12s），非业务结果。13:19–13:20 熔断恢复后补跑，O- track 一次取得 HTTP 404/code 3006。首轮原文：.tmp/w190/logs/w212-mp23-track-O301.attempt1.json、w212-mp23-track-O301.attempt2.json、w212-mp23-track-O301.json；补跑原文：.tmp/w190/logs/w212-retry-mp23-track-O301.json（补跑汇总见 w212-delivery-retry-summary.json）。
- 说明：2 行 delivery_order（DELIVERING 1 + CANCELLED 1）足以支撑 PLAN 要求的 D- 带参 200 与（MP-24 的）CANCELLED 422+3007；无参请求与 O- 请求如实记录走不通/404+3006。

## MP-24 骑手实时位置 rider-location（D- / CANCELLED / O-）

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过（首轮 13:08 三条 GET 均被熔断 HTTP 503/code 5002 挡回；13:19–13:20 熔断恢复后补跑分别取得 200/code 0、422/code 3007、404/code 3006）
- 请求：`GET /delivery/orders/D-W190-2026122301/rider-location`｜HTTP 200｜code 0｜message 位置暂不可用｜traceId b89aef0e-a8a9-4ddc-8145-e6336c4922cd｜抓取 2026-12-24T13:19:57.636+08:00
  - 重试说明：首轮 3 次均 HTTP 503/code 5002（熔断阻挡，非业务结果）；13:19–13:20 熔断恢复后补跑，当次取得 HTTP 200/code 0（message=位置暂不可用，data=null）
  - 最终 data：null
  - 原始响应：.tmp/w190/logs/w212-retry-mp24-riderloc-D301.json
  - 首轮熔断记录（13:08，不作为最终业务结果；网关 deliveryCircuitBreaker 熔断阻挡（3 次尝试均 HTTP 503/code 5002，非业务结果））
    - 首轮尝试序列：HTTP 503/code 5002（2026-12-24T13:08:12.831+08:00） → HTTP 503/code 5002（2026-12-24T13:08:12.925+08:00） → HTTP 503/code 5002（2026-12-24T13:08:13.019+08:00）
    - 首轮原文：.tmp/w190/logs/w212-mp24-riderloc-D301.json、.tmp/w190/logs/w212-mp24-riderloc-D301.attempt1.json、.tmp/w190/logs/w212-mp24-riderloc-D301.attempt2.json
- 请求：`GET /delivery/orders/D-W190-2026122302/rider-location`｜HTTP 422｜code 3007｜message 状态不允许该操作｜traceId 7b1b96c3-870b-4b2b-98c2-431ea476e284｜抓取 2026-12-24T13:20:03.338+08:00
  - 重试说明：首轮 3 次均 HTTP 503/code 5002（熔断阻挡，非业务结果）；13:19–13:20 熔断恢复后补跑，当次取得 HTTP 422/code 3007（data.reason=LOCATION_NOT_VISIBLE）
  - 最终 data：{"reason":"LOCATION_NOT_VISIBLE"}
  - 原始响应：.tmp/w190/logs/w212-retry-mp24-riderloc-D302.json
  - 首轮熔断记录（13:08，不作为最终业务结果；网关 deliveryCircuitBreaker 熔断阻挡（3 次尝试均 HTTP 503/code 5002，非业务结果））
    - 首轮尝试序列：HTTP 503/code 5002（2026-12-24T13:08:13.043+08:00） → HTTP 503/code 5002（2026-12-24T13:08:13.129+08:00） → HTTP 503/code 5002（2026-12-24T13:08:13.217+08:00）
    - 首轮原文：.tmp/w190/logs/w212-mp24-riderloc-D302.json、.tmp/w190/logs/w212-mp24-riderloc-D302.attempt1.json、.tmp/w190/logs/w212-mp24-riderloc-D302.attempt2.json
- 请求：`GET /delivery/orders/O-W190-2026122301/rider-location`｜HTTP 404｜code 3006｜message 对象不存在｜traceId 7a772acb-211a-4a63-bfe7-1e0146bd303e｜抓取 2026-12-24T13:20:07.919+08:00
  - 重试说明：首轮 3 次均 HTTP 503/code 5002（熔断阻挡，非业务结果）；13:19–13:20 熔断恢复后补跑，当次取得 HTTP 404/code 3006
  - 最终 data：null
  - 原始响应：.tmp/w190/logs/w212-retry-mp24-riderloc-O301.json
  - 首轮熔断记录（13:08，不作为最终业务结果；网关 deliveryCircuitBreaker 熔断阻挡（3 次尝试均 HTTP 503/code 5002，非业务结果））
    - 首轮尝试序列：HTTP 503/code 5002（2026-12-24T13:08:13.313+08:00） → HTTP 503/code 5002（2026-12-24T13:08:13.415+08:00） → HTTP 503/code 5002（2026-12-24T13:08:13.435+08:00）
    - 首轮原文：.tmp/w190/logs/w212-mp24-riderloc-O301.json、.tmp/w190/logs/w212-mp24-riderloc-O301.attempt1.json、.tmp/w190/logs/w212-mp24-riderloc-O301.attempt2.json
- 断言 PASS：D-W190-2026122301（DELIVERING）rider-location HTTP 200 且 code=0（降级 data=null）（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：D-W190-2026122302（CANCELLED）rider-location 422+3007（预期 `HTTP 422/code 3007`，实测 `HTTP 422/code 3007`）
- 断言 PASS：422 响应 data.reason=LOCATION_NOT_VISIBLE（预期 `LOCATION_NOT_VISIBLE`，实测 `LOCATION_NOT_VISIBLE`）
- 断言 PASS：O- 请求 404+3006（首轮熔断恢复后补跑）（预期 `HTTP 404/code 3006`，实测 `HTTP 404/code 3006`）
- 说明：D-...301 rider-location 实测 HTTP 200/code 0，message=位置暂不可用、data=null：Redis 无实时骑手位置时的降级响应；PLAN 判据要求 D- 带参请求 HTTP 200，据此记 API 级通过，同时如实保留 data=null 与降级 message。
- 说明：13:08 首轮：3 条 rider-location 均被网关 deliveryCircuitBreaker 以 HTTP 503/code 5002 快速挡回（TIME_BASED 10s 窗口、最小 4 次调用、失败率阈值 50%、打开 12s），非业务结果；13:19–13:20 熔断恢复后补跑，三条均当次取得业务结果。首轮原文：.tmp/w190/logs/w212-mp24-riderloc-D301.attempt1.json、w212-mp24-riderloc-D301.attempt2.json、w212-mp24-riderloc-D301.json（D302、O301 同名前缀同结构）；补跑原文：.tmp/w190/logs/w212-retry-mp24-riderloc-D301.json、w212-retry-mp24-riderloc-D302.json、w212-retry-mp24-riderloc-O301.json；补跑汇总见 w212-delivery-retry-summary.json。
- 说明：2 行 delivery_order（DELIVERING 1 + CANCELLED 1）足以支撑 PLAN 要求的 D- 带参 200 与 CANCELLED 422+3007；O- 请求 404+3006。

## MP-06 信用分（1003 REGULATOR 无档案 → 404+3006）

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过
- 请求：`GET /cred/score/mine`｜HTTP 404｜code 3006｜message 对象不存在｜traceId 86f93a75-cfc2-4932-bde8-36b35858a242｜抓取 2026-12-24T13:08:14.730+08:00
  - 原始响应：.tmp/w190/logs/w212-mp06-score-mine-1003.json
- 断言 PASS：1003 的 GET /cred/score/mine 返回 404+3006（预期 `HTTP 404/code 3006`，实测 `HTTP 404/code 3006`）
- 说明：会话角色 role=REGULATOR、accountId=acc_1003；响应 message="对象不存在"。

## MP-43 交易互评 POST /trade/orders/O-190000000000000004/review

- 记录：API 级 + 页面级未做（本轮红线禁开微信开发者工具）
- 判定：API 级通过；首轮 504，重试 200（code 0；首轮原文见 attempt 文件）
- 请求：`POST /trade/orders/O-190000000000000004/review`｜HTTP 200｜code 0｜traceId d2eb21cb-6199-4421-9d95-ef343496f7c0｜抓取 2026-12-24T13:08:24.726+08:00
  - 尝试序列：HTTP 504/code 5002（2026-12-24T13:08:21.530+08:00） → HTTP 200/code 0（2026-12-24T13:08:24.726+08:00）
  - 重试说明：首轮 504，重试 200（code 0；首轮原文见 attempt 文件）
  - 原始响应：.tmp/w190/logs/w212-mp43-review.json
  - 首轮/中间尝试原文：.tmp/w190/logs/w212-mp43-review.attempt1.json
- reviewId：trev_129450073288347648
- 断言 PASS：HTTP 200 且 code=0（预期 `HTTP 200/code 0`，实测 `HTTP 200/code 0`）
- 断言 PASS：返回 reviewId 以 trev_ 开头（预期 `trev_*`，实测 `trev_129450073288347648`）
- 断言 PASS：发前 trade.trade_review 计数=0（预期 `0`，实测 `0`）
- 断言 PASS：发后 trade.trade_review 计数=发前+1（预期 `1`，实测 `1`）
- 断言 PASS：库内存在 order_id=190000000000000004 的评价行（预期 `存在`，实测 `129450073288347648`）
- 断言 PASS：库内 review_id 与响应 trev_ 前后一致（预期 `trev_129450073288347648`，实测 `trev_129450073288347648`）
- 说明：写前/写后计数与行明细见 w212-summary.json 的 db 字段及 w212-mp43-db-before.txt、w212-mp43-review-rows.json。

## 附：MP-05-control 不筛选红黑榜（对照，不计入判定）

- 请求：`GET /cred/redblack?page=1&pageSize=20`｜HTTP 200｜code 0｜traceId 1a593a8a-68f1-4404-aa9f-66d252781fe6｜抓取 2026-12-24T13:08:03.724+08:00
  - 原始响应：.tmp/w190/logs/w212-mp05-redblack-nofilter.json
- 说明：不筛选 total=22；库内 22 条 = 21 MERCHANT + 1 PERSON（PM 12:41 直查口径），仅用于解释筛选口径。

## 附：MP-43 写后 DB 复核

- 写前计数：trade.trade_review = 0（2026-12-24T13:08:21.528+08:00）
- 写后计数：trade.trade_review = 1（2026-12-24T13:08:31.242+08:00）
- 库内行：review_id=129450073288347648、order_id=190000000000000004、item_id=item_9001、reviewer_id=1001、reviewee_id=1002、rating=5、comment=W190 MP-43 补证评价（API 级）、created_at=2026-12-24 05:08:22.538
- 定稿复核：trade_review 1 行为 MP-43 计划内写操作；order_event 10 行未增删；order_202612 25 行、escrow_202612 25 行、delivery_order 2 行。（实测文件 .tmp/w190/logs/w212-final-db-recheck.txt）
- 编码说明：mysql CLI 不带 --default-character-set=utf8mb4 时中文列显示为 ?；已用 utf8mb4 复核，库内 comment 为 W190 MP-43 补证评价（API 级）。

## 附：会话来源

- 1001 CONSUMER：accountId=acc_1001、role=CONSUMER、会话取得（exp=2026-12-24T13:23:02.000+08:00，summary 不记录 token 值）。
- 1003 REGULATOR：accountId=acc_1003、role=REGULATOR、会话取得（exp=2026-12-24T13:23:14.000+08:00，summary 不记录 token 值）。

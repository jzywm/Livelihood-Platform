-- ===========================================================================
-- TRADE 交易服务 · 库表结构 V3（写操作幂等记录表）
-- 依据：openspec/changes/complete-trade-service/design.md D6（幂等键作用域 orderId + operation）；
--       specs/trade-service/spec.md「写操作幂等键」（同键重放 MUST 返回首次结果、MUST NOT 二次副作用）；
--       父 agent Ruling G12（正确性不依赖 Redis，本机无 Redis 也必须成立）。
--
-- 一、为什么是数据库承载
--   本机 / CI 没有 Redis（127.0.0.1:6379 不可连）。若把「同键重放返回首次结果」建在 Redis 上，
--   无 Redis 环境只能 fail-open，重放会落到状态机返回 3007 —— 不是契约要求的「首次结果」。
--   因此幂等记录落 MySQL：抢占行 = 首次请求，DONE 行携带首次结果快照供重放。
--   Redis 若可用只能做前置缓存，正确性不依赖它（本表是唯一事实源）。
--
-- 二、语义（与 _common IdempotencyStore 四操作一一对应）
--   claim    : INSERT IGNORE ... state=IN_PROGRESS；affected=1 = 抢到（首次执行）。
--   complete : UPDATE ... SET state='DONE', result_snapshot=? WHERE idem_key=? AND state='IN_PROGRESS'
--              （首次写入生效，不覆盖已有结果）。
--   find     : 按 idem_key 点查；state=IN_PROGRESS → 占位态（调用方等 2s，超时回 409 + 3008）；
--              state=DONE → 回放 result_snapshot（HTTP 200 + 首次响应体）。
--   release  : 首次执行抛异常时 DELETE 该行，使同一键可重试（不覆盖业务异常）。
--
-- 三、键与作用域
--   idem_key = "<order_id>:<operation>:<客户端 Idempotency-Key>"，主键即作用域键：
--   同一订单的 cancel 与 accept 即使复用同一把客户端键也互不干扰（D6）。
--   operation 列冗余保存场景名（cancel / accept / review），跨场景复用同一键时可识别冲突。
--   order_id 单列索引供排障（按订单查幂等记录），不参与唯一性（唯一性由主键承担）。
--
-- 四、过期
--   expires_at = created_at + trade.idempotency-ttl（缺省 24h）。本期只写不清理：
--   过期记录留待后续清理任务（P-30 同类待定项），不影响正确性（主键唯一性不依赖过期时间）。
--   时间列一律 DATETIME(3)，UTC 墙钟（与 V1/V2 同口径）。
-- ===========================================================================

CREATE TABLE trade_write_idempotency (
    idem_key        VARCHAR(160) NOT NULL COMMENT '幂等作用域键：order_id:operation:客户端 Idempotency-Key（主键）',
    order_id        BIGINT UNSIGNED NOT NULL COMMENT '订单 ID（雪花；作用域第一维）',
    operation       VARCHAR(16)  NOT NULL COMMENT '操作名：cancel / accept / review（作用域第二维 / 场景名）',
    state           VARCHAR(16)  NOT NULL COMMENT '执行状态：IN_PROGRESS 已抢占未完成 / DONE 已完成并回填结果',
    result_snapshot VARCHAR(255) NULL DEFAULT NULL COMMENT '首次结果快照（DONE 时非空；重放原样返回）',
    created_at      DATETIME(3)  NOT NULL COMMENT '抢占时刻（UTC 墙钟）',
    expires_at      DATETIME(3)  NOT NULL COMMENT '过期时刻（created_at + idempotency-ttl；本期只写不清理）',
    PRIMARY KEY (idem_key),
    KEY idx_order_id (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='写操作幂等记录（D6；同键重放返回首次结果，正确性不依赖 Redis）';
package com.msz.trade.application.order;

import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyException;
import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.idempotency.IdempotencyStore;
import com.msz.trade.domain.support.TradeBusinessException;
import java.util.Objects;
import java.util.function.Supplier;

/**
 * 三个写操作的幂等键闸门（任务 4.1 / 4.2 / design D6）。
 *
 * <p><b>作用域 = {@code orderId + operation}</b>：同一订单的 {@code cancel} 与 {@code accept}
 * 即使复用同一把客户端键也互不干扰；Redis 实际键形为
 * {@code msz:idempotency:<orderId>:<operation>:<Idempotency-Key>}（公共层再拼
 * {@code msz:idempotency:} 前缀与 {@code :result} 后缀）。</p>
 *
 * <p><b>为什么不能只靠状态机</b>（design D6 原文）：{@code /accept} 与 {@code /cancel} 自身有状态机
 * 幂等，但<b>时间轴事件不是幂等的</b>——重放会多写一条事件；{@code /review} 虽有唯一键兜底，
 * 重放会走异常分支返回 {@code 3007} 而不是首次结果。显式键同时解决「返回首次结果」与
 * 「不重复写事件/评价」。</p>
 *
 * <p><b>降级策略（Ruling G12）</b>：幂等记录落数据库（{@code trade_write_idempotency}），
 * <b>正确性不依赖 Redis</b>——本机与 CI 没有 Redis，若只靠 Redis fail-open，重放会落到状态机
 * 返回 {@code 3007} 而不是首次结果，不满足 spec。缺键仍是 {@code 400 + 1001}；
 * 同键并发（首个请求仍在执行）→ {@code 409 + 3008}，与下单幂等的既有口径一致。</p>
 *
 * <p><b>首次结果怎么回放</b>：本类只存字符串 payload（由调用方编码），重放时原样返回；
 * 调用方按各自的轻量编码解码（取消 → {@code CLOSED}、验收 → {@code status|action}、
 * 互评 → {@code reviewId}），避免把整份响应体塞进幂等存储。</p>
 */
public final class OrderWriteIdempotency {

    /** 取消操作名（幂等作用域第二维，也是 {@code _common} 的场景名后缀）。 */
    public static final String OPERATION_CANCEL = "cancel";

    /** 验收操作名。 */
    public static final String OPERATION_ACCEPT = "accept";

    /** 互评操作名。 */
    public static final String OPERATION_REVIEW = "review";

    /** 契约 {@code IdempotencyKey} 的 maxLength（_common/openapi.yaml）。 */
    static final int MAX_IDEMPOTENCY_KEY_LENGTH = 64;

    private final IdempotencyExecutor executor;

    /**
     * @param store 幂等记录存储（生产为数据库实现 {@code repository/JdbcWriteIdempotencyStore}）
     */
    public OrderWriteIdempotency(IdempotencyStore store) {
        this.executor = new IdempotencyExecutor(Objects.requireNonNull(store, "store"));
    }

    /**
     * 幂等执行：首次执行 {@code action} 并回填其返回值，同键重放原样返回首次结果。
     *
     * @param operation     操作名（{@link #OPERATION_CANCEL} / {@link #OPERATION_ACCEPT} /
     *                      {@link #OPERATION_REVIEW}），构成作用域第二维
     * @param orderId       订单 ID，构成作用域第一维
     * @param idempotencyKey 客户端 {@code Idempotency-Key}（缺失 → {@code 1001}；超 64 字符 → {@code 1002}）
     * @param action        首次执行的实际业务动作，其返回值即首次结果（非空）
     * @return 首次结果（首次执行的原值，或重放时读到的首次结果）
     * @throws TradeBusinessException 缺键 1001 / 超长 1002 / 占位未完成 3008（同键并发请求）
     */
    public String execute(String operation, long orderId, String idempotencyKey, Supplier<String> action) {
        Objects.requireNonNull(operation, "operation");
        Objects.requireNonNull(action, "action");
        String key = requireIdempotencyKey(idempotencyKey);
        // 场景名 = 操作名（与 trade_write_idempotency.operation 列逐字一致，重放时可按列还原）
        String scene = operation;
        try {
            return executor.execute(scene, scopedKey(orderId, operation, key), action);
        } catch (IdempotencyException e) {
            // 公共层只给平台码；本服务统一由 GlobalExceptionHandler 按码翻译（1001 → 400、3008 → 409）
            throw new TradeBusinessException(e.getCode(), e.getMessage());
        }
    }

    /**
     * 幂等键校验（与下单同一口径）：缺失/空白 → {@code 1001}；超 64 字符 → {@code 1002}。
     *
     * @param raw 请求头原值
     * @return 去首尾空白后的键
     * @throws TradeBusinessException 缺键 / 超长
     */
    public static String requireIdempotencyKey(String raw) {
        String key = raw == null ? "" : raw.trim();
        if (key.isEmpty()) {
            throw new TradeBusinessException(ErrorCode.PARAM_MISSING, "缺少 Idempotency-Key 请求头");
        }
        if (key.length() > MAX_IDEMPOTENCY_KEY_LENGTH) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    "Idempotency-Key 超过 " + MAX_IDEMPOTENCY_KEY_LENGTH + " 字符");
        }
        return key;
    }

    /**
     * 幂等存储键（{@code orderId + operation} 作用域 + 客户端键）。
     *
     * @param orderId       订单 ID
     * @param operation     操作名
     * @param idempotencyKey 客户端键（已归一）
     * @return 作用域内唯一的存储键
     */
    static String scopedKey(long orderId, String operation, String idempotencyKey) {
        return orderId + ":" + operation + ":" + idempotencyKey;
    }
}
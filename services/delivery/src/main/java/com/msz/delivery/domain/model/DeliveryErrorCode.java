package com.msz.delivery.domain.model;

import com.msz.common.api.ErrorCode;

/**
 * 本服务对外承诺的 8 个业务码（唯一集中定义处，handler / 业务代码一律引用本类，不写码值字面量）。
 *
 * <p><b>值不复制</b>：每个常量都别名到 {@link ErrorCode} 的同名常量，码值与默认文案的唯一权威源仍是
 * {@code services/_common}（{@link ErrorCode}）；本类只回答「DELIVERY 用哪几个码」与「各码对应哪条
 * spec 场景」，不另立一套数字。</p>
 *
 * <table border="1">
 *   <caption>业务码 → HTTP 状态 → 语义（spec `delivery-service`）</caption>
 *   <tr><th>常量</th><th>码</th><th>HTTP</th><th>语义 / 触发场景</th></tr>
 *   <tr><td>{@link #PARAM_MISSING}</td><td>1001</td><td>400</td><td>参数缺失：缺 {@code Idempotency-Key}、缺坐标（「缺坐标被拒绝」「缺幂等键被拒绝」）</td></tr>
 *   <tr><td>{@link #UNAUTHORIZED}</td><td>2001</td><td>401</td><td>未认证：{@code X-Internal-Token} 缺失/不匹配（fail-closed）、骑手/买家接口缺 {@code X-User-Id}</td></tr>
 *   <tr><td>{@link #FORBIDDEN}</td><td>2002</td><td>403</td><td>越权：非本单骑手 / 非本单买家（各「非本单…被拒」场景）</td></tr>
 *   <tr><td>{@link #RATE_LIMITED}</td><td>2004</td><td>429</td><td>限流：同一骑手去重窗口内重复心跳（「心跳超频被限流」）</td></tr>
 *   <tr><td>{@link #OBJECT_NOT_FOUND}</td><td>3006</td><td>404</td><td>对象不存在：订单号查不到（含网关对 {@code /delivery/internal/**} 的既有拦截口径）</td></tr>
 *   <tr><td>{@link #STATUS_NOT_ALLOWED}</td><td>3007</td><td>422</td><td>状态/围栏：非 {@code DELIVERING}、围栏外、送达后位置不可见（{@code data.reason} 见 {@link DeliveryErrorReason}）</td></tr>
 *   <tr><td>{@link #IDEMPOTENCY_CONFLICT}</td><td>3008</td><td>409</td><td>幂等冲突：同一 `Idempotency-Key` 被不同业务意图占用（D8）</td></tr>
 *   <tr><td>{@link #DEPENDENCY_TIMEOUT}</td><td>5002</td><td>503</td><td>依赖超时/熔断或无可用实例（不用于「Redis 不可用降级」：该场景必须返回「位置暂不可用」而非 5xx）</td></tr>
 * </table>
 *
 * <p><b>不新增码</b>：本期交付面（4 公开 + 1 内部）只用这 8 个码；需要新语义时先在契约与
 * {@code ErrorCode} 定档，本类随之增加，不在 handler 里就地翻译。</p>
 */
public final class DeliveryErrorCode {

    /**
     * 2001 未认证 → HTTP 401。
     *
     * <p>触发条件（`docs/api/04-接口文档.md` §1.5 + R14）：内部建单的 {@code X-Internal-Token}
     * 缺失或不匹配（fail-closed，不放行）；骑手/买家接口缺 {@code X-User-Id}（网关应已注入，
     * 直连时缺失即未认证）。</p>
     */
    public static final int UNAUTHORIZED = ErrorCode.UNAUTHORIZED;

    /** 1001 参数缺失（缺坐标 / 缺 {@code Idempotency-Key}）→ HTTP 400。 */
    public static final int PARAM_MISSING = ErrorCode.PARAM_MISSING;

    /** 2002 越权（非本单骑手 / 非本单买家）→ HTTP 403。 */
    public static final int FORBIDDEN = ErrorCode.FORBIDDEN;

    /** 2004 限流（心跳去重窗口内重复上报）→ HTTP 429。 */
    public static final int RATE_LIMITED = ErrorCode.RATE_LIMITED;

    /** 3006 对象不存在（订单号查不到）→ HTTP 404。 */
    public static final int OBJECT_NOT_FOUND = ErrorCode.OBJECT_NOT_FOUND;

    /** 3007 状态不允许 / 围栏校验失败 → HTTP 422（{@code data.reason} 区分原因）。 */
    public static final int STATUS_NOT_ALLOWED = ErrorCode.STATUS_NOT_ALLOWED;

    /** 3008 幂等键冲突 → HTTP 409。 */
    public static final int IDEMPOTENCY_CONFLICT = ErrorCode.IDEMPOTENCY_CONFLICT;

    /** 5002 依赖超时 / 熔断打开或无可用实例 → HTTP 503。 */
    public static final int DEPENDENCY_TIMEOUT = ErrorCode.DEPENDENCY_TIMEOUT;

    private DeliveryErrorCode() {
    }

    /**
     * 该码是否属于本服务承诺的 8 个业务码（供单测与后续组自检；不做运行期强制校验，
     * 避免把平台新增码挡在门外）。
     */
    public static boolean isDeliveryCode(int code) {
        return switch (code) {
            case UNAUTHORIZED, PARAM_MISSING, FORBIDDEN, RATE_LIMITED, OBJECT_NOT_FOUND,
                    STATUS_NOT_ALLOWED, IDEMPOTENCY_CONFLICT, DEPENDENCY_TIMEOUT -> true;
            default -> false;
        };
    }
}
package com.msz.acc.application.port;

/**
 * 第三方实名通道端口（S5 提供真实适配，唯一口径 R-02，不静默降级）。
 */
public interface RealnameChannelPort {

    /** 发起实名授权，返回授权页地址 authorizeUrl；通道不可用 → AccBusinessException(4001)。 */
    String requestAuthorization(String bizId, String mobile, String role);

    /**
     * 按业务号解析授权页地址：纯函数、不触达通道，返回值与 {@link #requestAuthorization} 首次签发**逐字相同**。
     *
     * <p>用于 D-ACC-03 幂等命中回填：契约 {@code RegisterResult.required} 含 {@code authorizeUrl}，
     * 而该值本身不落库（可由 {@code realname_record.biz_id} + 配置模板确定性重建）。</p>
     */
    String authorizeUrlOf(String bizId);

    /** 超时重查 JOB 用（S4 只定义不实现 JOB），按 bizId 回查通道结果。 */
    ChannelQueryResult queryResult(String bizId);
}

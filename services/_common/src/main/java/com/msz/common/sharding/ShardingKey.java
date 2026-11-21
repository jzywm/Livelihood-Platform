package com.msz.common.sharding;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 分表路由声明注解（标注在 Mapper 方法上）：声明分片键对应业务字段。
 * 本 S1 仅落地注解 + 按月路由拦截器（以 created_at 为准）。
 *
 * <p>业务键只用于「声明得出来、评审读得到」，不参与路由计算：路由口径始终是
 * {@link #createdAtField()} 的 UTC 月份（design.md 的 D3 与 tasks 2.2），
 * 这也是 acc 既有声明（{@code WalletFlowMapper} 的 {@code @ShardingKey}）
 * 不声明业务键也不受影响的原因。</p>
 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.METHOD)
public @interface ShardingKey {

    /** 账户维度分片字段名（预留，账户维度路由）。 */
    String accountIdField() default "accountId";

    /**
     * 业务键分片字段名，如 {@code circle}（forum_post）/ {@code post_id}（forum_reply）/
     * {@code merchant_id}（shop_review、merchant_post）。缺省空串表示未声明，
     * 以保持与 acc 既有声明逐字兼容（design.md「Decision Record」#1）。
     */
    String businessKeyField() default "";

    /** 创建时间业务字段名（按月路由依据）。 */
    String createdAtField() default "createdAt";
}

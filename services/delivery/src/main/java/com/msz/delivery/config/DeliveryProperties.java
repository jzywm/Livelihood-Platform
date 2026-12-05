package com.msz.delivery.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 本服务自有配置绑定（前缀 {@value #PREFIX}）。
 *
 * <p><b>键已定稿，本类不新增键</b>：五个键由任务 2.1 写入 {@code application.yml}，并在
 * {@code docs/联调口径/env.md} 登记为 E-53 / E-54 / E-55：
 * {@code delivery.redis.uri} / {@code delivery.internal-token} /
 * {@code delivery.geofence-radius-m} / {@code delivery.heartbeat-dedupe-seconds} /
 * {@code delivery.rider-loc-ttl-seconds}。</p>
 *
 * <p><b>缺省值策略</b>（本组裁决，写入 EVIDENCE）：</p>
 * <ul>
 *   <li>{@code application.yml} 对三项数值已给缺省（200 / 1 / 60），本类再给一次缺省只为
 *       「切片测试未加载 yml」时兜底，不改变生产取值；</li>
 *   <li>{@code geofence-radius-m}：<b>允许 0</b>（0 表示「只允许同点通过」，任务 7.3 要把它设成 0
 *       验收另一走向）；<b>负数在启动期 fail-fast</b>——负半径会让所有取货/送达都围栏失败，
 *       属于配置事故，不能静默跑起来；</li>
 *   <li>{@code heartbeat-dedupe-seconds} / {@code rider-loc-ttl-seconds}：<b>非正数在启动期
 *       fail-fast</b>——Redis {@code SET NX EX 0} 本身就是非法参数，静默改成 1 只会掩盖配置错误；</li>
 *   <li>{@code internal-token}：<b>允许为空</b>，语义是 fail-closed——内部端点全部 401（E-54），
 *       本组不在这里抛异常，由 4.1 的鉴权过滤器落实；</li>
 *   <li>{@code redis.uri}：<b>允许为空</b>，语义是「无 Redis」，由装配层退到进程内实现
 *       （父 agent 裁决 R1），不是配置错误。</li>
 * </ul>
 *
 * @param internalToken          内部端点 Token（{@code X-Internal-Token}），空 = fail-closed（E-54）
 * @param geofenceRadiusM        取货/送达围栏半径（米），0 合法、负数启动失败（E-55）
 * @param heartbeatDedupeSeconds 心跳去重窗口（秒），非正数启动失败（E-55 / D11）
 * @param riderLocTtlSeconds     实时位置键 {@code rider:loc:{rider_id}} 的 TTL（秒），非正数启动失败（E-55）
 * @param redis                  Redis 连接（{@code delivery.redis.uri}，空 = 无 Redis，R1）
 */
@ConfigurationProperties(prefix = DeliveryProperties.PREFIX)
public record DeliveryProperties(
        String internalToken,
        Integer geofenceRadiusM,
        Long heartbeatDedupeSeconds,
        Long riderLocTtlSeconds,
        Redis redis) {

    /** 配置前缀（{@code application.yml} 的 {@code delivery:} 段）。 */
    public static final String PREFIX = "delivery";

    /** 围栏半径缺省 200m（E-55 登记值）。 */
    public static final int DEFAULT_GEOFENCE_RADIUS_M = 200;

    /** 心跳去重窗口缺省 1s（E-55 登记值 / D11）。 */
    public static final long DEFAULT_HEARTBEAT_DEDUPE_SECONDS = 1L;

    /** 实时位置 TTL 缺省 60s（E-55 登记值）。 */
    public static final long DEFAULT_RIDER_LOC_TTL_SECONDS = 60L;

    /** 启动期校验：数值边界非法即让容器启动失败，不带着错误配置上线。 */
    public DeliveryProperties {
        if (geofenceRadiusM != null && geofenceRadiusM < 0) {
            throw new IllegalArgumentException(
                    "delivery.geofence-radius-m 不得为负: " + geofenceRadiusM
                            + "（0 合法，表示仅同点通过；环境变量 DELIVERY_GEOFENCE_RADIUS_M）");
        }
        if (heartbeatDedupeSeconds != null && heartbeatDedupeSeconds <= 0) {
            throw new IllegalArgumentException(
                    "delivery.heartbeat-dedupe-seconds 必须为正: " + heartbeatDedupeSeconds
                            + "（Redis SET NX EX 不接受非正 TTL；环境变量 DELIVERY_HEARTBEAT_DEDUPE_SECONDS）");
        }
        if (riderLocTtlSeconds != null && riderLocTtlSeconds <= 0) {
            throw new IllegalArgumentException(
                    "delivery.rider-loc-ttl-seconds 必须为正: " + riderLocTtlSeconds
                            + "（Redis SET 不接受非正 TTL；环境变量 DELIVERY_RIDER_LOC_TTL_SECONDS）");
        }
    }

    /**
     * Redis 连接子配置。
     *
     * @param uri 连接串（如 {@code redis://127.0.0.1:6379}）；空串或缺失 = 无 Redis（R1）
     */
    public record Redis(String uri) {
    }

    /** 内部 Token（缺失/空白返回空串；空串即 fail-closed 401，E-54）。 */
    public String effectiveInternalToken() {
        return internalToken == null ? "" : internalToken.trim();
    }

    /** 围栏半径（缺失取 {@value #DEFAULT_GEOFENCE_RADIUS_M}；0 合法，负数已在构造器拒绝）。 */
    public int effectiveGeofenceRadiusM() {
        return geofenceRadiusM == null ? DEFAULT_GEOFENCE_RADIUS_M : geofenceRadiusM;
    }

    /** 心跳去重窗口（缺失取 {@value #DEFAULT_HEARTBEAT_DEDUPE_SECONDS}；非正数已在构造器拒绝）。 */
    public long effectiveHeartbeatDedupeSeconds() {
        return heartbeatDedupeSeconds == null ? DEFAULT_HEARTBEAT_DEDUPE_SECONDS : heartbeatDedupeSeconds;
    }

    /** 实时位置 TTL（缺失取 {@value #DEFAULT_RIDER_LOC_TTL_SECONDS}；非正数已在构造器拒绝）。 */
    public long effectiveRiderLocTtlSeconds() {
        return riderLocTtlSeconds == null ? DEFAULT_RIDER_LOC_TTL_SECONDS : riderLocTtlSeconds;
    }

    /** Redis URI（缺失/空白返回空串，装配层据此选择内存兜底，R1）。 */
    public String redisUri() {
        if (redis == null || redis.uri() == null) {
            return "";
        }
        return redis.uri().trim();
    }
}
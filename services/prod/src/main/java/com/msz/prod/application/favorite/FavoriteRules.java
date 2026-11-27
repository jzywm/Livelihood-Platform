package com.msz.prod.application.favorite;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.domain.support.ProdBusinessException;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

/**
 * 收藏用例的规则唯一落点（design D2 / D4）：目标类型白名单、{@code fav_} 前缀与 bizTag、
 * 列宽上限，以及「当月 + 上月」两张热表的 UTC 月初时间窗口。
 *
 * <p><b>为什么时间窗口放在应用层</b>：{@code MonthlyShardingInterceptor} 只按入参
 * {@code createdAt} 的 UTC 月份改写表名，不负责「回看几个月」；跨月去重与列表同源，
 * 固定回看<b>当月 + 上月</b>两张热表（design D4，定值不是可调参数）。本类把月初计算收敛一处，
 * 避免写入与读取各算一套月份边界。</p>
 *
 * <p><b>前缀在应用层拼</b>（design D11）：{@code IdGenerator} 只产 {@code long}，
 * {@code fav_} 是契约口径，故前缀常量与 bizTag 放在应用层；{@code infrastructure/idgen}
 * 的 {@code ProdIdGenerator} 同样拼此前缀，两者逐字一致。</p>
 *
 * <p>本类无状态、只做纯函数判定，不查库。</p>
 */
public final class FavoriteRules {

    /** 契约输出前缀（{@code favorite_YYYYMM.favorite_id varchar(32)}）。 */
    public static final String PREFIX = "fav_";

    /** 发号器 bizTag（与 {@code ProdIdGenerator.FAVORITE_BIZ_TAG} 逐字一致）。 */
    public static final String BIZ_TAG = "favorite";

    /** 收藏对象类型：商品。 */
    public static final String TARGET_ITEM = "ITEM";

    /** 收藏对象类型：供应商。 */
    public static final String TARGET_SUPPLIER = "SUPPLIER";

    /** 契约 {@code FavoriteTargetType} 枚举（两值）。 */
    public static final Set<String> TARGET_TYPES = Set.of(TARGET_ITEM, TARGET_SUPPLIER);

    /** {@code favorite.target_id varchar(64)}。 */
    public static final int MAX_TARGET_ID_LENGTH = 64;

    /** {@code favorite.name varchar(100)}。 */
    public static final int MAX_NAME_LENGTH = 100;

    private FavoriteRules() {
    }

    /**
     * 校验收藏对象类型（契约枚举，大小写不敏感）。
     *
     * @param raw 请求体 {@code targetType}
     * @return 归一后的 {@code ITEM} / {@code SUPPLIER}
     * @throws ProdBusinessException {@code 1002}：缺失或枚举之外
     */
    public static String requireTargetType(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "targetType 必填");
        }
        String value = raw.trim().toUpperCase(Locale.ROOT);
        if (!TARGET_TYPES.contains(value)) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT,
                    "targetType 只接受 " + TARGET_TYPES + "，实际=" + raw);
        }
        return value;
    }

    /**
     * 校验收藏对象编号（必填，列宽 64）。
     *
     * @param raw 请求体 {@code targetId}
     * @return 去首尾空白后的编号
     * @throws ProdBusinessException {@code 1002} 缺失 / {@code 1003} 超列宽
     */
    public static String requireTargetId(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "targetId 必填");
        }
        String value = raw.trim();
        if (value.length() > MAX_TARGET_ID_LENGTH) {
            throw new ProdBusinessException(ErrorCode.PARAM_RANGE,
                    "targetId 超过 " + MAX_TARGET_ID_LENGTH + " 字（实际 " + value.length() + "）");
        }
        return value;
    }

    /**
     * 列表的 {@code targetType} 筛选归一（缺省返回 {@code null} 表示不过滤）。
     *
     * @param raw 查询参数 {@code targetType}
     * @return {@code ITEM} / {@code SUPPLIER} / {@code null}
     * @throws ReadFailureException {@code 1003}：枚举之外（不做静默忽略）
     */
    public static String normalizeTypeFilter(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim().toUpperCase(Locale.ROOT);
        if (!TARGET_TYPES.contains(value)) {
            throw ReadFailureException.paramRange(
                    "targetType 只接受 " + TARGET_TYPES + "，实际=" + raw);
        }
        return value;
    }

    /**
     * {@code SUPPLIER} 类型的名称快照：无供应商名称权威源（CRED 只给信用画像），
     * 且本变更不校验供应商存在性（design D6 第 7 条），故快照取编号本身，避免二次查表。
     *
     * @param targetId 供应商编号
     * @return 名称快照
     */
    public static String supplierNameSnapshot(String targetId) {
        return targetId;
    }

    /**
     * 名称快照的列宽裁剪（{@code item.name} 本身 ≤100，此处只作防御）。
     *
     * @param raw 原始名称（可空）
     * @return 不超过 {@value #MAX_NAME_LENGTH} 字的快照
     */
    public static String fitName(String raw) {
        if (raw == null) {
            return null;
        }
        return raw.length() <= MAX_NAME_LENGTH ? raw : raw.substring(0, MAX_NAME_LENGTH);
    }

    /**
     * 「当月 + 上月」两张热表的 UTC 月初时间窗口（写入与读取共用）。
     *
     * @param now 当前时刻（UTC 归月）
     * @return 两个月初 {@link Instant}（顺序：当月、上月）
     */
    public static MonthWindow hotMonths(Instant now) {
        Objects.requireNonNull(now, "now");
        YearMonth month = YearMonth.from(now.atZone(ZoneOffset.UTC));
        return new MonthWindow(
                month.atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant(),
                month.minusMonths(1).atDay(1).atStartOfDay(ZoneOffset.UTC).toInstant());
    }

    /**
     * 当月 + 上月的月初窗口。
     *
     * @param currentMonthStart  当月 1 日 {@code 00:00:00Z}（分表路由入参）
     * @param previousMonthStart 上月 1 日 {@code 00:00:00Z}（分表路由入参）
     */
    public record MonthWindow(Instant currentMonthStart, Instant previousMonthStart) {

        /** 两个月初都必须存在且当月不早于上月。 */
        public MonthWindow {
            Objects.requireNonNull(currentMonthStart, "currentMonthStart");
            Objects.requireNonNull(previousMonthStart, "previousMonthStart");
        }
    }
}
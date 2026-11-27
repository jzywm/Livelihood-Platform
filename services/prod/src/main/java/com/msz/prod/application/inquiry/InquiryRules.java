package com.msz.prod.application.inquiry;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.domain.support.ProdBusinessException;
import java.time.Instant;
import java.util.Locale;
import java.util.Set;

/**
 * 询价用例的规则唯一落点（design D2 / D14）：{@code inq_} 前缀与 bizTag、内容/可选字段列宽、
 * 状态位两值与 {@code responded_at} 的回填口径。
 *
 * <p><b>状态位口径</b>（D2 = A2）：契约 {@code InquiryStatus} 只有 {@code PENDING} /
 * {@code RESPONDED}；本变更<b>没有</b>「改为 RESPONDED」的写入口，创建恒 {@code PENDING}。
 * 读取时把存量行收敛成契约两值：空值按缺省 {@code PENDING}，{@code PENDING} 行一律不输出
 * {@code respondedAt}（即使库内有脏值），只有 {@code RESPONDED} 才回填 {@code responded_at}。</p>
 *
 * <p><b>内容校验</b>：{@code content} 必填且 ≤1000（超长 HTTP 400、不落库）；
 * {@code quantity}/{@code budget} 可选且各 ≤100（列宽）。码值只取 {@code ErrorCode} 常量。</p>
 */
public final class InquiryRules {

    /** 契约输出前缀（{@code inquiry_id varchar(32)}）。 */
    public static final String PREFIX = "inq_";

    /** 发号器 bizTag（与 {@code ProdIdGenerator.INQUIRY_BIZ_TAG} 逐字一致）。 */
    public static final String BIZ_TAG = "inquiry";

    /** 未回应状态（默认值）。 */
    public static final String PENDING = "PENDING";

    /** 已回应状态。 */
    public static final String RESPONDED = "RESPONDED";

    /** 契约 {@code InquiryStatus} 枚举（两值）。 */
    public static final Set<String> STATUSES = Set.of(PENDING, RESPONDED);

    /** {@code inquiry.content varchar(1000)}。 */
    public static final int MAX_CONTENT_LENGTH = 1000;

    /** {@code inquiry.quantity}/{@code budget varchar(100)}。 */
    public static final int MAX_OPTION_LENGTH = 100;

    private InquiryRules() {
    }

    /**
     * 校验询价内容（必填、≤1000）。
     *
     * @param raw 请求体 {@code content}
     * @return 原文（不去空白，避免改动用户输入）
     * @throws ProdBusinessException {@code 1002} 缺失 / {@code 1003} 超长（均 HTTP 400）
     */
    public static String requireContent(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "content 必填");
        }
        if (raw.length() > MAX_CONTENT_LENGTH) {
            throw new ProdBusinessException(ErrorCode.PARAM_RANGE,
                    "content 超过 " + MAX_CONTENT_LENGTH + " 字（实际 " + raw.length() + "）");
        }
        return raw;
    }

    /**
     * 校验可选字段（用量/预算）：空白归一为 {@code null}，超过列宽 → {@code 1003}。
     *
     * @param raw   字段原值
     * @param field 字段名（日志用）
     * @return 去首尾空白后的值或 {@code null}
     */
    public static String optionalText(String raw, String field) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim();
        if (value.length() > MAX_OPTION_LENGTH) {
            throw new ProdBusinessException(ErrorCode.PARAM_RANGE,
                    field + " 超过 " + MAX_OPTION_LENGTH + " 字（实际 " + value.length() + "）");
        }
        return value;
    }

    /**
     * 可选的编号字段归一（空白视为未提供）。
     *
     * @param raw {@code supplierId} / {@code itemId}
     * @return 去首尾空白后的值或 {@code null}
     */
    public static String optionalId(String raw) {
        return raw == null || raw.isBlank() ? null : raw.trim();
    }

    /**
     * 收件箱 {@code status} 筛选归一：缺省返回 {@code null}（不过滤）；契约枚举之外 → 1003。
     *
     * @param raw 查询参数 {@code status}
     * @return {@code PENDING} / {@code RESPONDED} / {@code null}
     * @throws ReadFailureException {@code 1003}
     */
    public static String normalizeStatusFilter(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim().toUpperCase(Locale.ROOT);
        if (!STATUSES.contains(value)) {
            throw ReadFailureException.paramRange("status 只接受 " + STATUSES + "，实际=" + raw);
        }
        return value;
    }

    /**
     * 读取时的状态位收敛：空值按缺省 {@code PENDING}；契约外字符串视为数据异常，
     * 显式失败而不是静默改造（列是 {@code ENUM}，正常不会出现）。
     *
     * @param raw 库内 {@code status}
     * @return {@code PENDING} / {@code RESPONDED}
     * @throws IllegalStateException 契约外状态值（由统一错误出口按 1003 拒绝）
     */
    public static String canonicalStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return PENDING;
        }
        String value = raw.trim().toUpperCase(Locale.ROOT);
        if (!STATUSES.contains(value)) {
            throw new IllegalStateException("inquiry.status 契约外取值：" + raw);
        }
        return value;
    }

    /**
     * {@code responded_at} 的输出口径：只有 {@code RESPONDED} 才回填，{@code PENDING} 恒空。
     *
     * @param status       收敛后的状态
     * @param respondedAt  库内应答时间（可空）
     * @return 输出用应答时间
     */
    public static Instant respondedAtOf(String status, Instant respondedAt) {
        return RESPONDED.equals(status) ? respondedAt : null;
    }
}
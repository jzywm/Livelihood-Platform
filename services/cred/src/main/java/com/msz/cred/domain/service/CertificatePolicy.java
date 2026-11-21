package com.msz.cred.domain.service;

import com.msz.cred.domain.model.CertStatus;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Objects;

/**
 * 证照状态推导策略（{@code certificate.valid_to} → {@code certificate.cert_status}，design D9）。
 *
 * <p><b>判定口径</b>（{@code services/cred/docs/er.md} §6.6 + design D9）：</p>
 * <ul>
 *   <li>{@code valid_to} 为空 → {@link CertStatus#VALID}（列可空；无到期日无从判定临期/过期）；</li>
 *   <li>{@code valid_to} 早于当天 → {@link CertStatus#EXPIRED}（已过期）；</li>
 *   <li>距到期 ≤ {@link #EXPIRING_DAYS} 天（含到期当天，即 0 天）→ {@link CertStatus#EXPIRING}；</li>
 *   <li>其余 → {@link CertStatus#VALID}。</li>
 * </ul>
 *
 * <p><b>阈值为常量，不新增 {@code cred.*} 配置项</b>：er.md §5.7 把「证照临期扫描窗口（EXPIRING 阈值）」
 * 列为待标定项，design D9 决定先以常量固化初值 30 天，待 §5.7 定档后再决定是否提为配置项。</p>
 *
 * <p>纯函数、无状态、无 IO、无框架依赖（G-06 域层边界）；时点由调用方显式传入，保证可测与可重放。</p>
 */
public final class CertificatePolicy {

    /**
     * 临期阈值（天）：距到期不超过该天数视为 {@link CertStatus#EXPIRING}。
     *
     * <p>初值 30 天；<b>{@code er.md} §5.7 待标定</b>——定档后本常量是唯一修改点。</p>
     */
    public static final int EXPIRING_DAYS = 30;

    private CertificatePolicy() {
    }

    /**
     * 按有效期推导证照状态。
     *
     * @param validTo 有效期至（可空；空表示无到期日）
     * @param today   判定基准日（不得为 null；调用方显式传入，便于重放与测试）
     * @return 推导出的证照状态
     */
    public static CertStatus statusOf(LocalDate validTo, LocalDate today) {
        Objects.requireNonNull(today, "today");
        if (validTo == null) {
            return CertStatus.VALID;
        }
        long daysToExpire = ChronoUnit.DAYS.between(today, validTo);
        if (daysToExpire < 0) {
            return CertStatus.EXPIRED;
        }
        if (daysToExpire <= EXPIRING_DAYS) {
            return CertStatus.EXPIRING;
        }
        return CertStatus.VALID;
    }
}
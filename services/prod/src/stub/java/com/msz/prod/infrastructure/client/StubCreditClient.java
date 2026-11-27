package com.msz.prod.infrastructure.client;

import com.msz.prod.application.port.CreditDimension;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import java.util.List;
import java.util.Optional;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * CRED 端口桩（任务 10.3，design D6）：<b>只在 {@code -Pstub} 构建 + {@code spring.profiles.active=stub}
 * 下存在</b>，与生产实现 {@link CredClient}（{@code @Profile("!stub")}）互斥。
 *
 * <p><b>为什么在 {@code src/stub/java}</b>：该源集只由 {@code -Pstub} 编译进产物，默认构建里
 * <b>零命中</b>（{@code DepStubBoundaryTest} 反向断言）；服务代码里没有「读 {@code PROD_DEP_STUB}
 * 选实现」的分支，桩的启用完全由构建 + profile 决定（E-18）。</p>
 *
 * <p><b>契约一致性</b>：返回类型就是端口的值对象 {@link CreditProfile} / {@link CreditDimension} /
 * {@link RedBlackStatus}，字段名、必填性与 {@code services/cred/docs/openapi.yaml} 的
 * {@code CreditScoreResult.score} / {@code dims[]}（{@code name} / {@code weight} / {@code score}）与
 * {@code RedBlackItem.listType} 逐条对应；数值一律落在契约区间（分数 0~100、权重 0~1），
 * 且 <b>不做任何假数据以外的加工</b>（不写对方、不落库）。</p>
 *
 * <p><b>固定夹具</b>（前端联调可预期，不随机）：{@code s_} 前缀 → 92 分 + 两维（放心档）；
 * {@code m_} 前缀 → 78 分 + 一维（关注档）；其它前缀 → 无记录（等价 CRED 404，列表按
 * {@code 0.0} + {@code trusted=false} 降级）。红黑榜：编号含 {@code black} → {@code BLACK}、
 * 含 {@code red} → {@code RED}、其余 {@code NONE}。</p>
 */
@Component
@Profile("stub")
public class StubCreditClient implements CreditReadPort {

    /** {@code s_} 主体（供应商）的固定信用分：落在「≥85 放心」档。 */
    public static final double SUPPLIER_SCORE = 92.0D;

    /** {@code m_} 主体（商户）的固定信用分：落在「60~84 关注」档。 */
    public static final double MERCHANT_SCORE = 78.0D;

    private static final String SUPPLIER_PREFIX = "s_";

    private static final String MERCHANT_PREFIX = "m_";

    @Override
    public Optional<CreditProfile> findCreditProfile(String subjectId) {
        String subject = subjectId == null ? "" : subjectId.trim();
        if (subject.startsWith(SUPPLIER_PREFIX)) {
            return Optional.of(CreditProfile.fromSource(SUPPLIER_SCORE, List.of(
                    new CreditDimension("基础合规", 0.6D, 95.0D),
                    new CreditDimension("经营行为", 0.4D, 87.5D))));
        }
        if (subject.startsWith(MERCHANT_PREFIX)) {
            return Optional.of(CreditProfile.fromSource(MERCHANT_SCORE, List.of(
                    new CreditDimension("基础合规", 1.0D, 78.0D))));
        }
        return Optional.empty();
    }

    @Override
    public RedBlackStatus findRedBlackStatus(String subjectId) {
        String subject = subjectId == null ? "" : subjectId.trim();
        if (subject.contains("black")) {
            return RedBlackStatus.BLACK;
        }
        if (subject.contains("red")) {
            return RedBlackStatus.RED;
        }
        return RedBlackStatus.NONE;
    }
}
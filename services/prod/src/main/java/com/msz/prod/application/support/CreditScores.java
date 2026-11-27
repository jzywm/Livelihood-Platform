package com.msz.prod.application.support;

import com.msz.prod.application.port.CreditDimension;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.pojo.bo.CreditDimValue;
import java.util.List;
import java.util.Optional;

/**
 * 信用分口径的唯一落点：无记录降级值、放心阈值、候选门槛，以及 {@code dims} → {@code creditDims} 的映射。
 *
 * <p><b>阈值出处</b>：{@code trusted = creditScore >= 85} 取 {@code packages/shared/src/credit.ts}
 * 的「≥85 放心」定档（2026-11-17 用户裁定）；候选门槛 ≥80 取 {@code er.md} §5.7 的定档值。
 * PROD 只在这里写一次数字，视图层不再比较。</p>
 *
 * <p><b>无信用分</b>：CRED 明确 404（主体无记录）经端口返回 {@link Optional#empty()}；契约
 * {@code creditScore} 是必填 number 且无 {@code null} 位置，故按 {@link #NO_CREDIT_SCORE}
 * （{@code 0.0}，最保守档）输出并令 {@code trusted=false}。这是「无信用分」标签的降级表示，
 * 不伪造真实分数；依赖超时/熔断仍按 504 + 5002 上抛，不走本降级。</p>
 *
 * <p>本类为无状态工具，不持有 Spring / MyBatis / Web 类型（G-05 只约束 import 方向）。</p>
 */
public final class CreditScores {

    /** 无信用分记录时的保守输出值（契约必填、无 null 位置；trusted 必为 false）。 */
    public static final double NO_CREDIT_SCORE = 0.0d;

    /** 放心供应商阈值（≥85，与 {@code packages/shared} 的三档定档一致）。 */
    public static final double TRUSTED_MIN_SCORE = 85.0d;

    /** 采购决策辅助的候选信用分门槛（≥80，{@code er.md} §5.7 已定档）。 */
    public static final double ASSIST_MIN_SCORE = 80.0d;

    private CreditScores() {
    }

    /** 取信用分；CRED 无记录时回落 {@link #NO_CREDIT_SCORE}。 */
    public static double scoreOf(Optional<CreditProfile> profile) {
        if (profile == null) {
            return NO_CREDIT_SCORE;
        }
        return profile.map(CreditProfile::creditScore).orElse(NO_CREDIT_SCORE);
    }

    /** 放心供应商派生：只有 ≥85 为 true（无信用分经 {@code 0.0} 自然为 false）。 */
    public static boolean trusted(double creditScore) {
        return creditScore >= TRUSTED_MIN_SCORE;
    }

    /** 候选门槛：≥80 才有资格进入决策辅助（缺失信用分经 {@code 0.0} 自然不入选）。 */
    public static boolean assistEligible(double creditScore) {
        return creditScore >= ASSIST_MIN_SCORE;
    }

    /** {@code CreditProfile.dims} → {@code creditDims}；无快照/无维度返回空列表（不是 null）。 */
    public static List<CreditDimValue> dimsOf(Optional<CreditProfile> profile) {
        if (profile == null || profile.isEmpty()) {
            return List.of();
        }
        return profile.get().creditDims().stream()
                .map(CreditScores::toValue)
                .toList();
    }

    private static CreditDimValue toValue(CreditDimension dimension) {
        return new CreditDimValue(dimension.name(), dimension.weight(), dimension.score());
    }
}
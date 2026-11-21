package com.msz.cred.domain.service;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.ListType;
import com.msz.cred.domain.support.CredBusinessException;
import java.math.BigDecimal;
import java.util.Optional;

/**
 * 信用分与红黑榜领域策略（design D8）：分数夹紧 {@code 0~100}、榜单阈值 {@code ≥85 红 / <60 黑}。
 *
 * <p><b>分数口径</b>：{@code credit_score.score} 列为 {@code decimal(5,2)}（er.md §6.7 第 373 行），
 * 故分数一律用 {@link BigDecimal} 承载，不以 {@code double}/{@code int} 替代（避免二进制浮点误差与精度丢失）。
 * {@link #clamp} 把事件累加后的越界值夹回 {@code [0,100]}（design D7：{@code score = clamp(旧分 + points, 0, 100)}）。</p>
 *
 * <p><b>阈值口径</b>（er.md §5.7 已定档 2026-09-11）：{@code score >= 85} → {@link ListType#RED}；
 * {@code score < 60} → {@link ListType#BLACK}；{@code [60, 85)} 落榜（{@link Optional#empty()}）。
 * 边界取「≥85」与「<60」：85 分整进红榜、60 分整既不进红榜也不进黑榜。</p>
 *
 * <p>纯函数、无状态、无 IO、无框架依赖（G-06 域层边界）；码值只取 {@link ErrorCode} 常量（design D13：
 * 不新增错误码），分数缺失按参数缺失（1001）拒绝，不静默当 0 分处理。</p>
 */
public final class CreditScorePolicy {

    /** 信用分下界（er.md §6.7：0~100）。 */
    public static final BigDecimal MIN_SCORE = new BigDecimal("0");

    /** 信用分上界（er.md §6.7：0~100）。 */
    public static final BigDecimal MAX_SCORE = new BigDecimal("100");

    /** 红榜阈值：{@code score >= 85} 进红榜（er.md §5.7 定档）。 */
    public static final BigDecimal RED_THRESHOLD = new BigDecimal("85");

    /** 黑榜阈值：{@code score < 60} 进黑榜（er.md §5.7 定档）。 */
    public static final BigDecimal BLACK_THRESHOLD = new BigDecimal("60");

    private CreditScorePolicy() {
    }

    /**
     * 把信用分夹紧到 {@code [0, 100]}。
     *
     * <p>入参精度原样保留（不二次四舍五入）：列 {@code decimal(5,2)} 的落库精度由数据层负责，
     * 本方法只表达「越界值收敛到边界」这一业务口径。</p>
     *
     * @param score 信用分（可为任意精度；不得为 null）
     * @return 夹紧后的分数：小于 0 → {@link #MIN_SCORE}，大于 100 → {@link #MAX_SCORE}，其余原值
     * @throws CredBusinessException 分数缺失（1001）
     */
    public static BigDecimal clamp(BigDecimal score) {
        if (score == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "信用分必填");
        }
        if (score.compareTo(MIN_SCORE) < 0) {
            return MIN_SCORE;
        }
        if (score.compareTo(MAX_SCORE) > 0) {
            return MAX_SCORE;
        }
        return score;
    }

    /**
     * 按信用分判定榜单类型（每日刷新任务的唯一阈值口径，design D8）。
     *
     * @param score 信用分（不得为 null；越界值不夹紧，按原值比较——脏数据不影响阈值方向）
     * @return {@code ≥85} → {@link ListType#RED}；{@code <60} → {@link ListType#BLACK}；其余 → 空（落榜）
     * @throws CredBusinessException 分数缺失（1001）
     */
    public static Optional<ListType> listTypeOf(BigDecimal score) {
        if (score == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "信用分必填");
        }
        if (score.compareTo(RED_THRESHOLD) >= 0) {
            return Optional.of(ListType.RED);
        }
        if (score.compareTo(BLACK_THRESHOLD) < 0) {
            return Optional.of(ListType.BLACK);
        }
        return Optional.empty();
    }
}
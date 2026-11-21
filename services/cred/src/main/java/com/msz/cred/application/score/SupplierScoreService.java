package com.msz.cred.application.score;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.domain.service.ScoreDimPolicy.DimValue;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.ScoreDimItem;
import com.msz.cred.pojo.bo.SupplierScoreResult;
import com.msz.cred.pojo.dto.SupplierScoreRequest;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.repository.CreditScoreDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import org.springframework.stereotype.Service;

/**
 * 供应商信用分回写用例（CRED-15：{@code POST /cred/score/supplier}，契约
 * {@code x-external-interfaces}，openapi.yaml:1217-1255）。
 *
 * <p><b>权威归属（本类的核心约束）</b>：供应商信用分由 TRACE 按 T-05 公式
 * （资质 30% + 履约 30% + 口碑 30% + 贡献 10%）计算后回写，CRED 只做<b>唯一权威存储与公示</b>
 * （SSOT C-02、proposal「信用分权威」段、er.md §6.7 / §7.7）。因此本类：</p>
 * <ul>
 *   <li><b>不</b>对 {@code score} 做任何夹紧（clamp 是 D7 给评分事件「旧分 + points」定的口径，不是回写口径）；</li>
 *   <li><b>不</b>按 {@code dims} 的权重/维度分反推或重算总分；</li>
 *   <li><b>不</b>校验/补全维数（四维是 TRACE 的公式产物，契约只要求 {@code dims} 非空数组）。</li>
 * </ul>
 *
 * <p><b>落库口径</b>：以 {@code (subject_type=SUPPLIER, supplier_id)} 为联合主键 upsert——调用
 * {@link CreditScoreDao#saveScore(CreditScore, Integer)} 时把 {@code expectedVersion} 传 {@code null}，
 * 即 {@code ON DUPLICATE KEY UPDATE} 幂等覆盖（{@code CreditScoreMapper#upsert}）：首次写入建行，
 * 同一供应商重复回写只覆盖分值/维度/trusted 并自增 {@code version}，<b>不新增主体行</b>
 * （spec Scenario「重复回写不新增主体」）。</p>
 *
 * <p><b>列取值</b>：{@code updated_source = TRACE}（回写来源固定，er.md §6.7 取值表）；{@code trusted}
 * 取报文，缺省 {@code false}（er.md 默认 0）；{@code dims} 经 {@link ScoreDimPolicy#toJson} 原样序列化为
 * JSON 文本（该列是 JSON，读回由 {@code CreditScoreSummaryFactory} / {@code ScoreDimPolicy#parseDims}
 * 还原，<b>不</b>走两维默认兜底）；{@code deductions} 写空数组 {@code []}——供应商无扣分明细语义
 * （{@code ScoreDeduction} 只属于商户/人员），写空数组而非 {@code null} 可避免重复回写把已有 JSON 写成
 * {@code NULL}。</p>
 *
 * <p><b>鉴权</b>：{@code X-Internal-Token} 由 {@code InternalTokenFilter} 在 Filter 层校验并写 401
 * （design D6 + 任务 6.1），本类与 {@code SupplierScoreController} <b>不</b>读 Token、<b>不</b>自写 401。</p>
 *
 * <p><b>装配（DEVIATION）</b>：{@code config/CredScheduleConfiguration} 不在任务 6.3 写域内，而
 * {@code SupplierScoreController} 必须拿到本 Bean，故按同变更 {@code application/merchant} 与
 * {@code application/person} 的既有先例以 {@code @Service} 声明（组件扫描根为
 * {@code com.msz.cred}，见 {@code CredApplication}），不改 {@code config/} 任何文件。</p>
 */
@Service
public class SupplierScoreService {

    /** 回写来源服务字面量（er.md §6.7 {@code updated_source} 取值，契约「TRACE → CRED」）。 */
    public static final String SOURCE_TRACE = "TRACE";

    /** 首次建行的版本号（er.md §6.7 {@code version} 默认 0；重复回写由 SQL 自增）。 */
    private static final int FIRST_VERSION = 0;

    /** 供应商行的扣分明细占位（空数组 JSON，非 null：重复回写不得把该列写成 NULL）。 */
    private static final String EMPTY_DEDUCTIONS = "[]";

    private final CreditScoreDao creditScoreDao;

    public SupplierScoreService(CreditScoreDao creditScoreDao) {
        this.creditScoreDao = Objects.requireNonNull(creditScoreDao, "creditScoreDao");
    }

    /**
     * 按 TRACE 报文 upsert 供应商信用分（幂等覆盖，不新增主体行）。
     *
     * @param request 回写报文（不得为 null）
     * @param now     写入时间（接入层传入，便于测试固定时间；null 时取当前时间）
     * @return 落库值回显
     * @throws CredBusinessException 必填项缺失（1001）；{@code supplierId} 非法（1002）
     */
    public SupplierScoreResult writeBack(SupplierScoreRequest request, LocalDateTime now) {
        Objects.requireNonNull(request, "request");
        String supplierNo = requireSupplierId(request.supplierId());
        BigDecimal score = requireScore(request.score());
        List<DimValue> dims = requireDims(request.dims());
        long supplierId = parseSupplierId(supplierNo);
        boolean trusted = Boolean.TRUE.equals(request.trusted());
        LocalDateTime updatedAt = now == null ? LocalDateTime.now() : now;

        CreditScore row = new CreditScore();
        row.setSubjectType(SubjectType.SUPPLIER.code());
        row.setSubjectId(supplierId);
        row.setScore(score);
        row.setDims(ScoreDimPolicy.toJson(dims));
        row.setDeductions(EMPTY_DEDUCTIONS);
        row.setTrusted(trusted);
        row.setVersion(FIRST_VERSION);
        row.setUpdatedSource(SOURCE_TRACE);
        row.setUpdatedAt(updatedAt);

        // expectedVersion = null → 幂等覆盖（ON DUPLICATE KEY UPDATE）：重复回写只覆盖、不新增行。
        creditScoreDao.saveScore(row, null);

        return new SupplierScoreResult(
                ScoreSubjects.format(SubjectType.SUPPLIER, supplierId),
                score,
                dimItems(dims),
                trusted,
                ScoreTimes.isoInstant(updatedAt));
    }

    /**
     * {@code supplierId} 解析。
     *
     * <p>{@code SUPPLIER} 引用 TRACE {@code supplier_id}，本服务不重新发号、不加前缀（er.md §6.7 /
     * §7.7），正常入参就是裸十进制。此处复用 {@link ScoreSubjects#parseId}（即
     * {@link BusinessNo#parse}）的唯一解析口径：<b>写入口与读接口
     * {@code GET /cred/scores/{supplierId}}（{@code ScoreQueryService}）必须对同一个字符串得到同一个
     * {@code subject_id}</b>，否则回写后的公示会查不到；前缀剥离只用于路由解析，主体类型由
     * {@code subject_type} 固定为 {@code SUPPLIER}，不受入参形态影响。</p>
     *
     * @throws CredBusinessException 空值/非十进制（1002）
     */
    private static long parseSupplierId(String supplierNo) {
        return ScoreSubjects.parseId(supplierNo);
    }

    private static String requireSupplierId(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING,
                    "供应商编号缺失（supplierId 为契约必填，1001）");
        }
        return raw;
    }

    private static BigDecimal requireScore(BigDecimal score) {
        if (score == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING,
                    "信用分缺失（score 为契约必填，1001）");
        }
        return score;
    }

    /**
     * 四维构成原样解析（不重算、不补默认维、不改权重）。
     *
     * <p>契约把 {@code dims} 声明为 {@code required}，其元素 {@code ScoreDim} 必填 {@code name} /
     * {@code score}（{@code weight} 可选）。空数组视为未提供构成（TRACE 的 T-05 公式必产四维），按 1001 拒绝，
     * 避免落库 {@code []} 后被读侧按 design D7 的两维默认值兜底、与「四维原样回读」相悖。</p>
     */
    private static List<DimValue> requireDims(List<SupplierScoreRequest.Dim> raw) {
        if (raw == null || raw.isEmpty()) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING,
                    "维度构成缺失（dims 为契约必填且必须至少一维，1001）");
        }
        List<DimValue> dims = new ArrayList<>(raw.size());
        for (SupplierScoreRequest.Dim dim : raw) {
            if (dim == null) {
                throw new CredBusinessException(ErrorCode.PARAM_MISSING,
                        "维度构成含空项（dims 元素不得为 null，1001）");
            }
            if (dim.name() == null || dim.name().isBlank()) {
                throw new CredBusinessException(ErrorCode.PARAM_MISSING,
                        "维度名缺失（ScoreDim.name 为契约必填，1001）");
            }
            if (dim.score() == null) {
                throw new CredBusinessException(ErrorCode.PARAM_MISSING,
                        "维度分缺失（ScoreDim.score 为契约必填，1001）");
            }
            dims.add(new DimValue(dim.name(), dim.weight(), dim.score()));
        }
        return List.copyOf(dims);
    }

    private static List<ScoreDimItem> dimItems(List<DimValue> dims) {
        List<ScoreDimItem> items = new ArrayList<>(dims.size());
        for (DimValue dim : dims) {
            items.add(new ScoreDimItem(dim.name(), dim.weight(), dim.score()));
        }
        return List.copyOf(items);
    }
}
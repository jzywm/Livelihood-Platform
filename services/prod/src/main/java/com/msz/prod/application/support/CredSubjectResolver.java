package com.msz.prod.application.support;

import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.repository.SupplierBindingMapper;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 信用主体号解析：<b>「供应商号 → CRED 主体号」的唯一落点</b>（design D3，任务 3.2）。
 *
 * <p><b>为什么必须唯一</b>：P-50 的教训是「逐调用点手拼」——六处各写一遍，一旦规则错了就是
 * 六处一致地错，而且因为处处一致反而更难发现。本类是全服务唯一做换算的地方，六个调用面
 * （商品详情 {@code ItemDetailQuery}、选品广场 {@code MarketSearchQuery}、供应商档案
 * {@code SupplierProfileQuery}、决策辅助 {@code AssistQuery}、秒杀列表与详情
 * {@code SeckillActivityQuery}）一律经它取值。</p>
 *
 * <p><b>P-66 已定档（方案②，{@code supplier_binding.cred_subject_id} 为唯一权威映射）</b>：
 * 供应商号分支读取该供应商的 ACTIVE 绑定行，取第一条非空（trim 后非空）的
 * {@code cred_subject_id} 返回 {@code RESOLVED} + 该主体号；全部为空/空白（或没有 ACTIVE 绑定行）
 * 则保持 {@code UNRESOLVED}，按无信用分降级（fail-closed，不推断、不拼串）。</p>
 *
 * <p>历史上唯一用过的拼接 {@code "m_" + accountId} 已被任务 3.1 取证<b>判为不等价</b>——
 * CRED 的 {@code merchant_id} 是入驻时 {@code infra-idgen} 发的雪花号，{@code account_id}
 * 只是它的 {@code uk_account} 唯一键，两者不相等（证据见 {@code design.md} Open Questions 第 4 条与
 * {@code .tmp/fanout/.../g3-cred-mapping.md}）。故在任何情况下：</p>
 * <ul>
 *   <li>MUST NOT 把供应商号 {@code s_0001} 原样送 CRED（CRED 回 {@code 400 + 1002}）；</li>
 *   <li>MUST NOT 把 {@code s_0001} 截成 {@code 0001} 当主体号——那是<b>合法裸十进制</b>，
 *       CRED 会接受并静默查到<b>别的主体</b>，比现状的 {@code 504} 更难排查；</li>
 *   <li>MUST NOT 用「账户号加前缀」一类推断拼接冒充权威映射。</li>
 * </ul>
 *
 * <p><b>绑定表仍然读</b>：{@code supplier_binding} 的查询同时在解析链里区分
 * 「该供应商在本域确有 ACTIVE 绑定但<u>尚无权威主体号</u>」（{@link CredSubjectResolution#UNRESOLVED}）
 * 与「该供应商在本域没有任何绑定」（同样 {@code UNRESOLVED}，但 WARN 文案不同）。两态对响应
 * 都是「无信用分」，区别只在日志可排查性——不因此伪造任何主体号。</p>
 *
 * <p><b>分层约束</b>（design D3）：本类 MUST NOT 引入 Web / Servlet 类型，MUST NOT 反向依赖
 * controller，与 {@link SupplierBindingResolver} 同层同级（{@code application/support}）。</p>
 */
@Service
public final class CredSubjectResolver {

    /** 绑定生效的唯一状态值（与 {@code SupplierBindingResolver} 同源，避免各处写死字符串）。 */
    private static final String STATUS_ACTIVE = SupplierBindingResolver.STATUS_ACTIVE;

    /** 本域供应商号前缀（{@code services/prod/docs/er.md} 的供应商编号口径）。 */
    private static final String SUPPLIER_PREFIX = "s_";

    /**
     * 是否放开「账户号加前缀」映射的具名开关（design D5 要求的「具名常量集中声明，默认关闭」）。
     *
     * <p><b>默认关闭且永久不放开</b>：拼接已被取证判为不等价，放开即等于「六处一致地查错主体」。
     * {@code P-66} 已定档方案②，换算实现改为读取 {@code supplier_binding.cred_subject_id} 权威列；
     * 本常量与对应的死分支仅保留作「禁止推断拼接」的显式标记，不构成任何放开路径。</p>
     */
    static final boolean ACCOUNT_PREFIX_MAPPING_ENABLED = false;

    private static final Logger log = LoggerFactory.getLogger(CredSubjectResolver.class);

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory 6 表共享的 MyBatis 工厂（与 {@link SupplierBindingResolver} 同一装配来源）
     */
    public CredSubjectResolver(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 解析结果：三态 + 可直接送给 CRED 的主体号（仅 {@link CredSubjectResolution#RESOLVED} 时非空）。
     *
     * @param resolution 三态之一
     * @param subjectId  已解析的 CRED 主体号；未解析 / 无档案时为 {@code null}（<b>不是空串</b>，
     *                   避免调用方误把它当「合法主体」送出去）
     * @param supplierId 原始供应商号（用于 WARN 与排查，原样保留，不做任何裁剪）
     */
    public record Resolution(CredSubjectResolution resolution, String subjectId, String supplierId) {

        /** 是否拿到了可送 CRED 的主体号。 */
        public boolean isResolved() {
            return resolution == CredSubjectResolution.RESOLVED && subjectId != null && !subjectId.isBlank();
        }

        /** 是否为「无信用分」降级态。 */
        public boolean isMissing() {
            return !isResolved();
        }
    }

    /**
     * 把本域供应商号解析为 CRED 认可的主体号（六个调用面的唯一入口）。
     *
     * <p><b>权威映射（P-66 方案②）</b>：{@code s_} 前缀输入读取该供应商的 ACTIVE 绑定行
     * （{@code ORDER BY account_id ASC}），取第一条非空（trim 后非空）的
     * {@code supplier_binding.cred_subject_id} 返回 {@link CredSubjectResolution#RESOLVED} 与该主体号；
     * 没有 ACTIVE 绑定行、或所有绑定行的该列均为空/空白时，保持
     * {@link CredSubjectResolution#UNRESOLVED} 并打一条<b>含供应商号</b>的 WARN（fail-closed，
     * 不推断、不拼串）。非 {@code s_} 前缀的输入原样返回（与改造前的行为一致：那可能是调用方
     * 已经拿到的权威主体号，例如 CRED 侧回传的 {@code m_} 号）。</p>
     *
     * @param supplierId 本域供应商号（允许 {@code null} / 空白：视为未解析，不抛异常）
     * @return 解析结果（永不为 {@code null}）
     */
    public Resolution resolve(String supplierId) {
        String trimmed = supplierId == null ? "" : supplierId.trim();
        if (trimmed.isEmpty()) {
            return new Resolution(CredSubjectResolution.UNRESOLVED, null, "");
        }
        if (!trimmed.startsWith(SUPPLIER_PREFIX)) {
            // 非供应商号：调用方已持有权威主体号（如 m_ / p_ / 裸十进制），原样透传，不做任何换算。
            return new Resolution(CredSubjectResolution.RESOLVED, trimmed, trimmed);
        }
        // ── 以下是供应商号分支：只认供应商 ACTIVE 绑定行上的 cred_subject_id 权威映射（P-66 方案②）
        List<SupplierBindingEntity> bindings = selectActiveBindings(trimmed);
        for (SupplierBindingEntity binding : bindings) {
            String subjectId = binding.getCredSubjectId();
            if (subjectId != null && !subjectId.isBlank()) {
                return new Resolution(CredSubjectResolution.RESOLVED, subjectId.trim(), trimmed);
            }
        }
        if (ACCOUNT_PREFIX_MAPPING_ENABLED && !bindings.isEmpty()) {
            // 死代码：开关默认关闭且永不打开（P-66 已定档方案②，权威映射在上一段读取）。保留结构
            // 同时用编译期常量让静态检查能证明「当前不存在放开路径」。
            long accountId = bindings.get(0).getAccountId();
            if (accountId > 0L) {
                return new Resolution(CredSubjectResolution.RESOLVED, "m_" + accountId, trimmed);
            }
        }
        if (bindings.isEmpty()) {
            log.warn("CRED 主体号未解析（本域无 ACTIVE 供应商绑定）：supplierId={}，按无信用分降级", trimmed);
        } else {
            log.warn("CRED 主体号未解析（ACTIVE 供应商绑定行的 cred_subject_id 均为空，P-66 权威映射缺失，"
                    + "不得用账户号加前缀推断）：supplierId={}，绑定账户数={}，按无信用分降级",
                    trimmed, bindings.size());
        }
        return new Resolution(CredSubjectResolution.UNRESOLVED, null, trimmed);
    }

    /**
     * 把「CRED 明确无记录」也归并成同一条解析结果（供 {@code CredClient} 的实现侧在 {@code 404} /
     * {@code 3006} 时回填，保证三态在同一处产出）。
     *
     * @param supplierId 原始供应商号
     * @return {@link CredSubjectResolution#NO_RECORD} 的解析结果
     */
    public Resolution noRecord(String supplierId) {
        String trimmed = supplierId == null ? "" : supplierId.trim();
        log.warn("CRED 无该主体的信用分记录：supplierId={}，按无信用分降级", trimmed);
        return new Resolution(CredSubjectResolution.NO_RECORD, null, trimmed);
    }

    /**
     * 读取该供应商的全部绑定行，只保留 {@code ACTIVE} 的那些（{@code DISABLED} 视为未绑定）。
     *
     * <p>排序由 SQL 写死 {@code ORDER BY account_id ASC}（{@code SupplierBindingMapper} 的契约），
     * 本方法不再二次排序——即便将来放开映射，选中哪条也是确定的。</p>
     */
    private List<SupplierBindingEntity> selectActiveBindings(String supplierId) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<SupplierBindingEntity> rows = session.getMapper(SupplierBindingMapper.class)
                    .selectAllBySupplierId(supplierId);
            session.commit();
            if (rows == null || rows.isEmpty()) {
                return List.of();
            }
            return rows.stream()
                    .filter(Objects::nonNull)
                    .filter(row -> STATUS_ACTIVE.equals(row.getStatus()))
                    .toList();
        }
    }

    /**
     * 从 {@link Optional} 形态的信用快照还原「该主体是否真的存在记录」。
     *
     * <p>供调用面在取分后把「空 Optional」翻译成 {@link CredSubjectResolution#NO_RECORD}，
     * 使三态在<b>整条链路上</b>只有一个来源（解析点本身），而不是每个调用面各判一次。</p>
     *
     * @param resolution 解析点给出的结果
     * @param profile    {@code CreditReadPort} 的返回
     * @return 归并后的三态：已解析且有快照 → {@code RESOLVED}；已解析但空 → {@code NO_RECORD}；其余不变
     */
    public CredSubjectResolution mergeWithProfile(Resolution resolution, Optional<?> profile) {
        Objects.requireNonNull(resolution, "resolution");
        if (resolution.isResolved()) {
            return profile != null && profile.isPresent()
                    ? CredSubjectResolution.RESOLVED
                    : CredSubjectResolution.NO_RECORD;
        }
        return resolution.resolution();
    }
}

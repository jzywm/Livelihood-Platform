package com.msz.prod.application.supplier;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.pojo.bo.SupplierAccountBinding;
import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.repository.SupplierBindingMapper;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 卖家账户权威映射读取用例（本变更 7.1）：{@code GET /prod/internal/suppliers/{supplierId}/account}。
 *
 * <p><b>权威在 PROD</b>：映射唯一权威是本域 {@code supplier_binding}（{@code er.md} §7.7，口径 C-19），
 * TRADE 不读他人库、不以字符串截取猜账户号、不默认填 {@code 0}。本类是这条内部读的唯一用例入口，
 * <b>只读</b>——不 {@code insert}/{@code update} 绑定行，不自动建绑定，不改绑定状态。</p>
 *
 * <p><b>三种结果，逐条对齐契约</b>：</p>
 * <ol>
 *   <li>该 {@code supplier_id} <b>查无任何绑定行</b> → {@code 404 + 3006}（不以空 200 表达）；</li>
 *   <li>有行且存在 {@code ACTIVE} → {@code 200 + status=ACTIVE}，{@code accountId} 取
 *       {@code account_id} 最小的一条（见下方 Ruling C）；</li>
 *   <li>有行但全部 {@code DISABLED} → {@code 200 + status=DISABLED}（<b>不是 404</b>）：
 *       {@code er.md} §7.7 的「解绑置状态、不删行」要求能区分「从未绑定」与「已解绑」，
 *       统一 404 会把解绑痕迹抹掉；调用方（TRADE）对 ②③ 之外的任何结果一律 fail-closed
 *       {@code 504 + 5002} 且不落单（契约 {@code DISABLED} 分支的 MUST）。</li>
 * </ol>
 *
 * <p><b>多条 {@code ACTIVE} 的取值裁决（Ruling C）</b>：{@code supplier_binding} 允许同一
 * {@code supplier_id} 对应多个 {@code account_id}（交接期旧绑未被禁用）。此时取 {@code account_id}
 * <b>最小</b>的那条——账户号递增分配，最小号 = 最早绑定 = 历史主运营方；宁可不静默切换卖家账户
 * （切换会让发货/审核鉴权指向错误的人），同时打一条 WARN 暴露脏数据（含 {@code supplierId} 与
 * 全部候选 {@code accountId}）。排序在 SQL 里写死 {@code ORDER BY account_id ASC}
 * （{@code SupplierBindingMapper#selectAllBySupplierId}），本类再用
 * {@link Comparator#comparingLong} 取一次最小值，<b>不依赖数据库返回顺序</b>。</p>
 *
 * <p><b>入参校验</b>：{@code supplierId} 为空或格式非法（非 {@code s_} 前缀 / 超 32 字符 / 含非法字符）
 * → {@code 400 + 1001}。该分支是防御性拦截：{@code supplier_binding.supplier_id} 是 {@code varchar(32)}、
 * 契约示例一律 {@code s_} 前缀，明显非法的入参不该走一次无用查询；合法但查无的行仍按 ① 回 3006。</p>
 *
 * <p><b>落位</b>：{@code application/} 只依赖 {@code repository} 与 {@code pojo}，不碰 Web 类型
 * （不读 HTTP 头、不接收 {@code HttpServletRequest}），G-05 满足；因此可脱离 Servlet 单测。</p>
 */
@Service
public class SupplierAccountQuery {

    private static final Logger log = LoggerFactory.getLogger(SupplierAccountQuery.class);

    /** 绑定生效的唯一状态值（复用解析链的唯一常量，避免两处字面量漂移）。 */
    private static final String STATUS_ACTIVE = SupplierBindingResolver.STATUS_ACTIVE;

    /** 解绑留痕状态（{@code er.md} §7.7：解绑置 {@code DISABLED}、不删行）。 */
    private static final String STATUS_DISABLED = "DISABLED";

    /** {@code s_} 前缀 + {@code varchar(32)} 宽度：明显非法的入参在查询前挡掉。 */
    private static final Pattern SUPPLIER_ID_PATTERN = Pattern.compile("^s_[A-Za-z0-9_]{1,29}$");

    /** 一切取值都以 {@code account_id} 升序为准（排序在 SQL 写死，这里再兜一次）。 */
    private static final Comparator<SupplierBindingEntity> BY_ACCOUNT_ID_ASC =
            Comparator.comparingLong(SupplierBindingEntity::getAccountId);

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory PROD 6 表共享的 MyBatis 工厂（由 {@code config/ShardingConfiguration} 装配）
     */
    public SupplierAccountQuery(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 解析 {@code supplierId} 的卖家账户。
     *
     * @param rawSupplierId 路径参数 {@code supplierId}（{@code s_} 前缀；允许首尾空白，会被裁剪）
     * @return 绑定账户号 + 绑定状态（{@code ACTIVE} 或 {@code DISABLED}，均为 DDL 枚举原值）
     * @throws ReadFailureException 查无绑定行 → {@code 404 + 3006}；入参为空/格式非法 → {@code 400 + 1001}
     */
    public SupplierAccountBinding load(String rawSupplierId) {
        String supplierId = normalizeSupplierId(rawSupplierId);
        List<SupplierBindingEntity> rows = selectAllBySupplierId(supplierId);
        if (rows.isEmpty()) {
            throw ReadFailureException.notFound("supplier_binding 查无 supplierId：" + supplierId);
        }
        List<SupplierBindingEntity> active = rows.stream()
                .filter(row -> STATUS_ACTIVE.equals(row.getStatus()))
                .toList();
        if (active.isEmpty()) {
            // 有行但全部解绑：按契约以 status=DISABLED 表达（不是 404，解绑留痕必须可见）。
            SupplierBindingEntity disabled = rows.stream().min(BY_ACCOUNT_ID_ASC).orElseThrow();
            return new SupplierAccountBinding(disabled.getAccountId(), STATUS_DISABLED);
        }
        SupplierBindingEntity chosen = active.stream().min(BY_ACCOUNT_ID_ASC).orElseThrow();
        if (active.size() > 1) {
            // Ruling C：多条 ACTIVE 是脏数据，取最小号但必须留痕，禁止静默切换卖家账户。
            List<Long> candidateAccountIds = active.stream()
                    .map(SupplierBindingEntity::getAccountId)
                    .sorted()
                    .toList();
            log.warn("supplier_binding 存在多条 ACTIVE 绑定，按 account_id 最小取值（不静默切换卖家账户）"
                            + " [supplierId={}, candidateAccountIds={}, chosenAccountId={}]",
                    supplierId, candidateAccountIds, chosen.getAccountId());
        }
        return new SupplierAccountBinding(chosen.getAccountId(), STATUS_ACTIVE);
    }

    /** 一次读一个 session（与 {@code SupplierBindingResolver} 同口径：不缓存连接、不持有跨方法会话）。 */
    private List<SupplierBindingEntity> selectAllBySupplierId(String supplierId) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<SupplierBindingEntity> rows = session.getMapper(SupplierBindingMapper.class)
                    .selectAllBySupplierId(supplierId);
            session.commit();
            return rows == null ? List.of() : rows;
        }
    }

    /**
     * 校验并归一 {@code supplierId}。
     *
     * @param raw 路径参数原值
     * @return 裁剪空白后的合法供应商号
     * @throws ReadFailureException 空值或格式非法 → {@code 400 + 1001}（契约该 operation 未声明 400，
     *                             这是防御性拦截，码值取 {@link ErrorCode#PARAM_MISSING}）
     */
    static String normalizeSupplierId(String raw) {
        String supplierId = raw == null ? "" : raw.trim();
        if (supplierId.isEmpty()) {
            throw new ReadFailureException(ErrorCode.PARAM_MISSING, "supplierId 为空");
        }
        if (!SUPPLIER_ID_PATTERN.matcher(supplierId).matches()) {
            throw new ReadFailureException(ErrorCode.PARAM_MISSING,
                    "supplierId 格式非法（要求 s_ 前缀、≤32 字符、仅字母数字下划线）：" + supplierId);
        }
        return supplierId;
    }
}
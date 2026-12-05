package com.msz.prod.application.supplier;

import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.pojo.bo.SupplierPickup;
import com.msz.prod.pojo.bo.SupplierPickupPoint;
import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.repository.SupplierBindingMapper;
import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 供应商取货点读取用例：{@code GET /prod/internal/suppliers/{supplierId}/pickup}（口径 C-21，设计 D1）。
 *
 * <p><b>权威在 PROD</b>：取货点属于供应商主数据，三列落在本域 {@code supplier_binding}
 * （{@code er.md} §6.7 / §7.7，V4 迁移追加）。本类是这条内部读的唯一用例入口，<b>只读</b>——
 * 不 {@code insert}/{@code update} 绑定行，不自动建绑定，<b>不生成、不推断、不回填坐标</b>
 * （design D1「登记由初始化/运维提供」）。</p>
 *
 * <p><b>三种结果，逐条对齐契约</b>：</p>
 * <ol>
 *   <li>该 {@code supplier_id} <b>查无任何绑定行</b> → {@code 404 + 3006}（不以空对象/空 200 表达）；</li>
 *   <li>有绑定行且取货点三列齐备 → {@code 200}，{@code pickup} 含 {@code detail}/{@code lng}/{@code lat}，
 *       数值原样带出（{@code decimal(10,6)} 不缩位、不四舍五入）；</li>
 *   <li>有绑定行但三列不全（含<b>部分登记</b>：任一项为 {@code null} 或详址为空白）→ {@code 200} +
 *       {@code pickup=null}；<b>绑定本身仍然有效</b>，供应商归属解析不受影响。</li>
 * </ol>
 *
 * <p><b>{@code DISABLED} 不是 404</b>：解绑置状态、不删行（{@code er.md} §7.7），本用例按契约
 * 原样返回 {@code status=DISABLED}，由调用方（TRADE）自行 fail-closed；只有查无行才是 404 + 3006。</p>
 *
 * <p><b>多条绑定行的取值裁决</b>：与卖家账户内部读（{@link SupplierAccountQuery}，Ruling C）保持
 * <b>同一口径</b>——优先取 {@code ACTIVE} 行、再按 {@code account_id} 最小；全部 {@code DISABLED}
 * 时取最小号。取货点是供应商级主数据，同一供应商的多条绑定行理应登记同一份坐标；此处不新造
 * 「取哪一行的坐标」规则，直接复用既有裁决，避免两个内部读对同一供应商给出互相矛盾的绑定状态。</p>
 *
 * <p><b>入参校验</b>：复用 {@link SupplierAccountQuery#normalizeSupplierId(String)}——空值/格式非法
 * → {@code 400 + 1001}，与账户内部读同一道防御性拦截（合法但查无的行仍按 ① 回 3006）。</p>
 *
 * <p><b>落位</b>：{@code application/} 只依赖 {@code repository} 与 {@code pojo}，不碰 Web 类型
 * （不读 HTTP 头、不接收 {@code HttpServletRequest}），G-05 满足；可脱离 Servlet 单测。</p>
 */
@Service
public class SupplierPickupQuery {

    /** 绑定生效的唯一状态值（复用解析链的唯一常量，避免两处字面量漂移）。 */
    private static final String STATUS_ACTIVE = SupplierBindingResolver.STATUS_ACTIVE;

    /** 解绑留痕状态（{@code er.md} §7.7：解绑置 {@code DISABLED}、不删行）。 */
    private static final String STATUS_DISABLED = "DISABLED";

    /** 与账户内部读同一裁决：一切取值都以 {@code account_id} 升序为准。 */
    private static final Comparator<SupplierBindingEntity> BY_ACCOUNT_ID_ASC =
            Comparator.comparingLong(SupplierBindingEntity::getAccountId);

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory PROD 6 表共享的 MyBatis 工厂（由 {@code config/ShardingConfiguration} 装配）
     */
    public SupplierPickupQuery(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 读取 {@code supplierId} 的绑定状态与取货点（只读，幂等）。
     *
     * @param rawSupplierId 路径参数 {@code supplierId}（{@code s_} 前缀；允许首尾空白，会被裁剪）
     * @return 供应商编号 + 绑定状态 + 取货点（未登记/部分登记时 {@code pickup=null}）
     * @throws ReadFailureException 查无绑定行 → {@code 404 + 3006}；入参为空/格式非法 → {@code 400 + 1001}
     */
    public SupplierPickup load(String rawSupplierId) {
        String supplierId = SupplierAccountQuery.normalizeSupplierId(rawSupplierId);
        List<SupplierBindingEntity> rows = selectAllBySupplierId(supplierId);
        if (rows.isEmpty()) {
            throw ReadFailureException.notFound("supplier_binding 查无 supplierId：" + supplierId);
        }
        SupplierBindingEntity chosen = choose(rows);
        String status = STATUS_ACTIVE.equals(chosen.getStatus()) ? STATUS_ACTIVE : STATUS_DISABLED;
        return new SupplierPickup(supplierId, status, toPickupPoint(chosen));
    }

    /** 与 {@link SupplierAccountQuery} 同裁决：优先 {@code ACTIVE} 的最小账户号，否则全部行的最小号。 */
    private static SupplierBindingEntity choose(List<SupplierBindingEntity> rows) {
        List<SupplierBindingEntity> active = rows.stream()
                .filter(row -> STATUS_ACTIVE.equals(row.getStatus()))
                .toList();
        return (active.isEmpty() ? rows : active).stream().min(BY_ACCOUNT_ID_ASC).orElseThrow();
    }

    /**
     * 三列齐备才构造取货点；任一缺失（含空白详址）返回 {@code null}。
     *
     * <p><b>为什么空白详址算未登记</b>：契约要求 {@code pickup.required=[detail,lng,lat]}，
     * 空串/纯空白是「占位」而不是「登记」，按未登记处理符合「未登记即空、不得占位」的口径。</p>
     */
    private static SupplierPickupPoint toPickupPoint(SupplierBindingEntity row) {
        String detail = row.getPickupDetail();
        BigDecimal lng = row.getPickupLng();
        BigDecimal lat = row.getPickupLat();
        if (detail == null || detail.trim().isEmpty() || lng == null || lat == null) {
            return null;
        }
        return new SupplierPickupPoint(detail, lng, lat);
    }

    /** 一次读一个 session（与 {@link SupplierAccountQuery} 同口径：不缓存连接、不持有跨方法会话）。 */
    private List<SupplierBindingEntity> selectAllBySupplierId(String supplierId) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<SupplierBindingEntity> rows = session.getMapper(SupplierBindingMapper.class)
                    .selectAllBySupplierId(supplierId);
            session.commit();
            return rows == null ? List.of() : rows;
        }
    }
}
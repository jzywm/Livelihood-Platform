package com.msz.prod.application.support;

import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.repository.SupplierBindingMapper;
import java.util.Objects;
import java.util.Optional;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 供应商归属解析器：<b>解析链唯一落点</b>（design D13）——账户号 → {@code supplier_id}（或「未绑定」）。
 *
 * <p><b>签名只吃 {@code accountId}</b>：本类不读 HTTP 头、不碰 Web 类型（没有
 * {@code HttpServletRequest} / {@code @RequestHeader}），头值由控制器取出后作为 {@code accountId}
 * 传入；解析结果与请求体的对照也只在 {@link #checkOwnership(long, String)} 一处完成。</p>
 *
 * <p><b>五处调用面</b>（全部先经本类拿 {@code supplierId}，不各自查表）：上架
 * {@code POST /prod/items}、我的商品 {@code GET /prod/items/mine}、下架
 * {@code POST /prod/items/{itemId}/delist}、审核 {@code POST /prod/items/{itemId}/review}、
 * 询价收件箱 {@code GET /prod/inquiries}。</p>
 *
 * <p><b>绑定语义</b>（{@code services/prod/docs/er.md} §6.7 / §7.7）：{@code supplier_binding}
 * 以 {@code account_id} 为主键（一账户至多一条），<b>只有 {@code status=ACTIVE} 才算绑定</b>；
 * {@code DISABLED}（解绑置状态、不删行）与「查无该账户」一律视为未绑定。</p>
 *
 * <p><b>写入来源</b>：绑定行<b>只由种子/运维登记写入</b>（Flyway 种子
 * {@code V3__supplier_binding_seed.sql} 或运维脚本），本变更不新增绑定类 operation，
 * 也<b>不做「首次上架自动绑定」</b>——本类只读，绝不 {@code insert}/{@code update}，
 * 未登记账号不会被自动建行。</p>
 *
 * <p><b>会话口径</b>：与 CRED 的 DAO 一致——{@code ProdDaoSupport} 产出的
 * {@link SqlSessionFactory} 每次读打开一个 session，{@code getMapper} 后即关闭；不缓存连接、
 * 不持有跨方法会话。</p>
 *
 * <p><b>装配</b>：组 4 的写域没有合适装配点，本类以 {@link Service} 标记为容器 Bean，
 * 构造依赖的 {@link SqlSessionFactory} 由 {@code config/ShardingConfiguration} 的
 * {@code prodSqlSessionFactory} 提供（不新增 {@code config/} Bean，也不改数据层装配）。</p>
 */
@Service
public final class SupplierBindingResolver {

    /** 绑定生效的唯一状态值（与 DDL {@code ENUM('ACTIVE','DISABLED')} 逐字一致）。 */
    public static final String STATUS_ACTIVE = "ACTIVE";

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory 6 表共享的 MyBatis 工厂（由 {@code config/ShardingConfiguration} 装配）
     */
    public SupplierBindingResolver(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 解析账户对应的供应商号（上架 / 我的商品 / 下架 / 审核 / 询价收件箱共用）。
     *
     * @param accountId ACC 账户号（由控制器从 {@code X-User-Id} 取出，本类不读头）
     * @return {@code ACTIVE} 绑定对应的 {@code supplierId}；无行或 {@code DISABLED} 返回
     *         {@link Optional#empty()}（「未绑定」，由调用方按 403 + 2002 处理）
     */
    public Optional<String> resolve(long accountId) {
        SupplierBindingEntity binding = selectByAccountId(accountId);
        if (binding == null || !STATUS_ACTIVE.equals(binding.getStatus())) {
            return Optional.empty();
        }
        String supplierId = binding.getSupplierId();
        if (supplierId == null || supplierId.isBlank()) {
            return Optional.empty();
        }
        return Optional.of(supplierId.trim());
    }

    /**
     * 上架归属校验（任务 4.3）：把契约的两条边界收敛成返回值语义，控制器只负责翻译。
     *
     * <p><b>判定顺序</b>（与 design D6 第 6 条一致）：</p>
     * <ol>
     *   <li>请求的 {@code supplierId} 非空且 {@code supplier_binding} 查无该 {@code supplier_id}
     *       → {@link SupplierOwnership.Verdict#SUPPLIER_NOT_REGISTERED}（<b>422 + 3005</b>，
     *       「供应商未入驻」）；</li>
     *   <li>该账号无绑定 / 绑定 {@code DISABLED} → {@link SupplierOwnership.Verdict#NOT_BOUND}
     *       （<b>403 + 2002</b>）；</li>
     *   <li>绑定存在但请求值与绑定值不一致 → {@link SupplierOwnership.Verdict#MISMATCH}
     *       （<b>403 + 2002</b>，不泄露供应商归属）；</li>
     *   <li>三者皆非 → {@link SupplierOwnership.Verdict#BOUND}，{@code item.supplier_id} 只写解析值。</li>
     * </ol>
     *
     * <p>两条拒绝路径都不落库；本方法只读，不自动建绑定行。</p>
     *
     * @param accountId           当前账号（绑定主体）
     * @param requestedSupplierId 请求体/路径里的供应商号（允许 {@code null}/空白：视为与绑定不符）
     * @return 判定结果（含 HTTP 状态与业务码，见 {@link SupplierOwnership}）
     */
    public SupplierOwnership checkOwnership(long accountId, String requestedSupplierId) {
        String requested = requestedSupplierId == null ? "" : requestedSupplierId.trim();
        if (!requested.isEmpty() && countBySupplierId(requested) <= 0) {
            return SupplierOwnership.supplierNotRegistered();
        }
        Optional<String> bound = resolve(accountId);
        if (bound.isEmpty()) {
            return SupplierOwnership.notBound();
        }
        if (!bound.get().equals(requested)) {
            return SupplierOwnership.mismatch();
        }
        return SupplierOwnership.bound(requested);
    }

    /** {@code PRIMARY KEY(account_id)} 点查；一次读一个 session（写后立即读不吃旧快照）。 */
    private SupplierBindingEntity selectByAccountId(long accountId) {
        try (SqlSession session = sessionFactory.openSession()) {
            SupplierBindingEntity binding = session.getMapper(SupplierBindingMapper.class)
                    .selectByAccountId(accountId);
            session.commit();
            return binding;
        }
    }

    /** {@code idx_supplier_id} 计数：契约 3005「供应商未入驻」的判定依据。 */
    private long countBySupplierId(String supplierId) {
        try (SqlSession session = sessionFactory.openSession()) {
            long count = session.getMapper(SupplierBindingMapper.class).countBySupplierId(supplierId);
            session.commit();
            return count;
        }
    }
}
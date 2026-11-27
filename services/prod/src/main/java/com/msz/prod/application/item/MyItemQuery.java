package com.msz.prod.application.item;

import com.msz.prod.application.support.PageWindows;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.pojo.bo.MyItemPage;
import com.msz.prod.pojo.bo.MyItemSummary;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 我的商品列表用例（{@code GET /prod/items/mine}）。
 *
 * <p><b>归属隔离</b>：{@code supplier_id} 只来自 {@link SupplierBindingResolver#resolve(long)}
 * （{@code X-User-Id → supplier_binding.supplier_id}，仅 {@code ACTIVE} 生效），查询按该值下推
 * {@code idx_supplier_status}，永不采用客户端传入的供应商号；无绑定 → {@code 403 + 2002}。</p>
 *
 * <p><b>伪造他人 {@code supplierId}</b>：契约没有该查询参数，但 {@code er.md} §7.7 要求
 * 「参数里的 {@code supplierId} 只做一致性自检」。控制器接受可选 {@code supplierId}，本用例在
 * 解析出本人绑定后与之比对：不一致（含他人已入驻的编号）→ {@code 403 + 2002}，且不改变过滤值。</p>
 *
 * <p><b>状态筛选</b>：只接受五值 {@code DRAFT/REVIEWING/LISTED/DELISTED/FORCE_DELISTED}；
 * 其它取值 → {@code 400 + 1003}（不做静默忽略，避免「筛了但筛错」）。</p>
 */
@Service
public class MyItemQuery {

    /** {@code item.status} 五值（与 {@code ItemStatus} 契约枚举逐字一致）。 */
    public static final Set<String> ITEM_STATUSES =
            Set.of("DRAFT", "REVIEWING", "LISTED", "DELISTED", "FORCE_DELISTED");

    private final SqlSessionFactory sessionFactory;

    private final SupplierBindingResolver supplierBindingResolver;

    /**
     * @param sessionFactory          6 表共享的 MyBatis 工厂
     * @param supplierBindingResolver 归属解析链（唯一落点）
     */
    public MyItemQuery(SqlSessionFactory sessionFactory, SupplierBindingResolver supplierBindingResolver) {
        this.sessionFactory = sessionFactory;
        this.supplierBindingResolver = supplierBindingResolver;
    }

    /**
     * 查询本人供应商的商品。
     *
     * @param accountId            ACC 账户号（控制器从 {@code X-User-Id} 取出）
     * @param requestedSupplierId  可选的 {@code supplierId} 自检值（不参与过滤；不一致即拒绝）
     * @param status               状态筛选（可空；五值之外 → 1003）
     * @param page                 页码（由 {@link PageWindows} 夹紧）
     * @param pageSize             每页条数（由 {@link PageWindows} 夹紧，上限 100）
     * @return 本人商品分页
     * @throws ReadFailureException 无绑定/归属不符（2002）、状态越界（1003）
     */
    public MyItemPage list(long accountId, String requestedSupplierId, String status,
                           Integer page, Integer pageSize) {
        Optional<String> resolved = supplierBindingResolver.resolve(accountId);
        if (resolved.isEmpty()) {
            throw ReadFailureException.forbidden(
                    "account " + accountId + " 无 ACTIVE 的 supplier_binding 绑定");
        }
        String supplierId = resolved.get();
        String requested = requestedSupplierId == null ? "" : requestedSupplierId.trim();
        if (!requested.isEmpty() && !requested.equals(supplierId)) {
            throw ReadFailureException.forbidden("请求的 supplierId 与绑定不一致（不泄露归属）");
        }

        String normalizedStatus = normalizeStatus(status);
        int normalizedPage = PageWindows.page(page);
        int normalizedPageSize = PageWindows.pageSize(pageSize);
        int offset = PageWindows.offset(normalizedPage, normalizedPageSize);

        try (SqlSession session = sessionFactory.openSession()) {
            ItemMapper mapper = session.getMapper(ItemMapper.class);
            long total = normalizedStatus == null
                    ? mapper.countBySupplier(supplierId)
                    : mapper.countBySupplierAndStatus(supplierId, normalizedStatus);
            List<ItemEntity> rows = normalizedStatus == null
                    ? mapper.selectBySupplier(supplierId, normalizedPageSize, offset)
                    : mapper.selectBySupplierAndStatus(supplierId, normalizedStatus,
                            normalizedPageSize, offset);
            List<MyItemSummary> items = rows.stream().map(MyItemQuery::toSummary).toList();
            return new MyItemPage(items, total, normalizedPage, normalizedPageSize);
        }
    }

    private static String normalizeStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String value = raw.trim();
        if (!ITEM_STATUSES.contains(value)) {
            throw ReadFailureException.paramRange("status 只接受 " + ITEM_STATUSES + "，实际=" + raw);
        }
        return value;
    }

    private static MyItemSummary toSummary(ItemEntity row) {
        return new MyItemSummary(
                "item_" + row.getItemId(),
                row.getName(),
                row.getCategory(),
                row.getPrice(),
                row.getUnit(),
                row.getStatus(),
                row.getCreatedAt());
    }
}
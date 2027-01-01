package com.msz.prod.application.review;

import com.msz.prod.application.item.ItemIdText;
import com.msz.prod.application.support.PageWindows;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.pojo.bo.ItemReviewTaskItem;
import com.msz.prod.pojo.bo.ItemReviewTaskPage;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 待审核商品列表用例（{@code GET /prod/items/review}）。
 *
 * <p><b>只读 REVIEWING</b>：查询固定 {@code status = 'REVIEWING'}，按 {@code created_at ASC,
 * item_id ASC} 排序（先提先审），分页沿用 {@link PageWindows} 既有归一规则。契约要求 MUST NOT
 * 借该接口读到非 {@code REVIEWING} 商品，因此不复用按供应商/状态的通用读接口。</p>
 *
 * <p><b>角色 fail-closed</b>：与审核动作 {@link ItemReviewFlow} 同口径——{@code X-User-Role}
 * 必须显式是 {@code OPERATOR} / {@code REGULATOR}，否则 {@code 403 + 2002}；供应商账号
 * （命中 {@code supplier_binding}）同样 {@code 403 + 2002}，不得借列表读到待审核商品。</p>
 */
@Service
public class ItemReviewTaskQuery {

    private final SqlSessionFactory sessionFactory;

    private final SupplierBindingResolver ownershipResolver;

    /**
     * @param sessionFactory    6 表共享的 MyBatis 工厂
     * @param ownershipResolver 归属解析链（供应商账号排除判定）
     */
    public ItemReviewTaskQuery(SqlSessionFactory sessionFactory,
                               SupplierBindingResolver ownershipResolver) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
        this.ownershipResolver = Objects.requireNonNull(ownershipResolver, "ownershipResolver");
    }

    /**
     * 分页查询待审核商品。
     *
     * @param accountId    ACC 账户号
     * @param reviewerRole 网关注入的 {@code X-User-Role}
     * @param page         页码（归一：缺省或小于 1 → 1）
     * @param pageSize     每页条数（归一：缺省或小于 1 → 20，上限 100）
     * @return 待审核商品分页
     * @throws ReadFailureException 非审核角色/供应商账号 → {@code 403 + 2002}
     */
    public ItemReviewTaskPage list(long accountId, String reviewerRole, Integer page, Integer pageSize) {
        requirePlatformReviewer(accountId, reviewerRole);
        int normalizedPage = PageWindows.page(page);
        int normalizedPageSize = PageWindows.pageSize(pageSize);
        int offset = PageWindows.offset(normalizedPage, normalizedPageSize);

        try (SqlSession session = sessionFactory.openSession()) {
            ItemMapper mapper = session.getMapper(ItemMapper.class);
            long total = mapper.countReviewing();
            List<ItemEntity> rows = mapper.selectReviewing(normalizedPageSize, offset);
            List<ItemReviewTaskItem> items = rows.stream().map(ItemReviewTaskQuery::toItem).toList();
            return new ItemReviewTaskPage(items, total, normalizedPage, normalizedPageSize);
        }
    }

    private void requirePlatformReviewer(long accountId, String reviewerRole) {
        String role = reviewerRole == null ? "" : reviewerRole.trim().toUpperCase(Locale.ROOT);
        if (!ItemReviewFlow.REVIEWER_ROLES.contains(role)) {
            throw ReadFailureException.forbidden(
                    "越权：待审核列表需要平台角色（OPERATOR/REGULATOR），实际角色="
                            + (reviewerRole == null ? "<缺失>" : reviewerRole));
        }
        if (ownershipResolver.resolve(accountId).isPresent()) {
            throw ReadFailureException.forbidden("越权：供应商账号不得读取待审核商品列表");
        }
    }

    private static ItemReviewTaskItem toItem(ItemEntity row) {
        return new ItemReviewTaskItem(
                ItemIdText.of(row.getItemId()),
                row.getName(),
                row.getCategory(),
                row.getPrice(),
                row.getUnit(),
                row.getCreatedAt());
    }
}

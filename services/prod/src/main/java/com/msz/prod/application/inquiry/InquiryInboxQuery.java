package com.msz.prod.application.inquiry;

import com.msz.prod.application.support.PageWindows;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.pojo.bo.InquiryPage;
import com.msz.prod.pojo.bo.InquirySummary;
import com.msz.prod.pojo.entity.InquiryEntity;
import com.msz.prod.repository.InquiryMapper;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 供应商询价收件箱用例（{@code GET /prod/inquiries}，契约 {@code InquiryPage}）。
 *
 * <p><b>归属隔离（R-03 / SEC-02）</b>：{@code supplier_id} <b>只</b>取
 * {@link SupplierBindingResolver#resolve(long)} 由 {@code X-User-Id} 解析的结果，
 * <b>永不接收客户端传入的 {@code supplierId}</b>（控制器不声明该查询参数）；
 * 无 {@code ACTIVE} 绑定 → {@code 403 + 2002}。</p>
 *
 * <p><b>只读</b>：不提供回应写入口（D2 = A2），{@code status}/{@code responded_at}
 * 由 {@link InquiryRules} 收敛为契约两值。</p>
 */
@Service
public class InquiryInboxQuery {

    private final SqlSessionFactory sessionFactory;

    private final SupplierBindingResolver supplierBindingResolver;

    /**
     * @param sessionFactory           6 表共享的 MyBatis 工厂
     * @param supplierBindingResolver  归属解析链（唯一落点）
     */
    public InquiryInboxQuery(SqlSessionFactory sessionFactory,
                             SupplierBindingResolver supplierBindingResolver) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
        this.supplierBindingResolver = Objects.requireNonNull(
                supplierBindingResolver, "supplierBindingResolver");
    }

    /**
     * 查询本人收到的询价。
     *
     * @param accountId ACC 账户号（{@code X-User-Id}，解析成供应商号后过滤）
     * @param status    状态筛选（可空；{@code PENDING}/{@code RESPONDED} 之外 → 1003）
     * @param page      页码（由 {@link PageWindows} 夹紧）
     * @param pageSize  每页条数（由 {@link PageWindows} 夹紧，上限 100）
     * @return 本人收件箱分页
     * @throws ReadFailureException 无绑定（2002）、状态越界（1003）
     */
    public InquiryPage list(long accountId, String status, Integer page, Integer pageSize) {
        String supplierId = supplierBindingResolver.resolve(accountId)
                .orElseThrow(() -> ReadFailureException.forbidden(
                        "account " + accountId + " 无 ACTIVE 的 supplier_binding 绑定"));
        String normalizedStatus = InquiryRules.normalizeStatusFilter(status);
        int normalizedPage = PageWindows.page(page);
        int normalizedPageSize = PageWindows.pageSize(pageSize);
        int offset = PageWindows.offset(normalizedPage, normalizedPageSize);

        try (SqlSession session = sessionFactory.openSession()) {
            InquiryMapper mapper = session.getMapper(InquiryMapper.class);
            long total = normalizedStatus == null
                    ? mapper.countInbox(supplierId)
                    : mapper.countInboxByStatus(supplierId, normalizedStatus);
            List<InquiryEntity> rows = normalizedStatus == null
                    ? mapper.selectInbox(supplierId, normalizedPageSize, offset)
                    : mapper.selectInboxByStatus(supplierId, normalizedStatus,
                            normalizedPageSize, offset);
            List<InquirySummary> items = rows.stream().map(InquiryInboxQuery::toSummary).toList();
            return new InquiryPage(items, total, normalizedPage, normalizedPageSize);
        }
    }

    /** 行 → 用例输出：状态位与 {@code responded_at} 按 {@link InquiryRules} 收敛。 */
    private static InquirySummary toSummary(InquiryEntity row) {
        String status = InquiryRules.canonicalStatus(row.getStatus());
        return new InquirySummary(
                row.getInquiryId(),
                row.getSupplierId(),
                row.getItemId(),
                row.getContent(),
                row.getQuantity(),
                row.getBudget(),
                status,
                InquiryRules.respondedAtOf(status, row.getRespondedAt()),
                row.getCreatedAt());
    }
}
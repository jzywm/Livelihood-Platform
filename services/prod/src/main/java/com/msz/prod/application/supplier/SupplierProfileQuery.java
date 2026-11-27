package com.msz.prod.application.supplier;

import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.application.support.CreditScores;
import com.msz.prod.application.support.ItemPaging;
import com.msz.prod.application.support.JsonColumnValues;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierNames;
import com.msz.prod.pojo.bo.MarketItemSummary;
import com.msz.prod.pojo.bo.SupplierProfileAggregate;
import com.msz.prod.pojo.bo.SupplierProfileSummary;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import com.msz.prod.repository.SupplierBindingMapper;
import java.util.List;
import java.util.Optional;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * 供应商主页用例（{@code GET /prod/suppliers/{supplierId}}，契约 {@code SupplierProfileResult}）。
 *
 * <p><b>存在性</b>：只在 {@code supplier_binding} 里查无该 {@code supplier_id} 时 {@code 404 + 3006}
 * （契约该 operation 只声明 404；不产生 3005）。</p>
 *
 * <p><b>三段聚合</b>：{@code supplierProfile}（{@code trusted = creditScore >= 85}）+
 * {@code creditDims}（CRED {@code dims}，可为空列表）+ {@code items}（{@code status=LISTED}）。
 * {@code qualifications} 无权威数据源，视图层固定输出 {@code []}（task 6.4），本用例不构造。</p>
 *
 * <p><b>信用缺失不阻断</b>：CRED 明确 404 → 端口返回 {@link Optional#empty()}，本用例按
 * {@link CreditScores#NO_CREDIT_SCORE}（0.0）+ {@code trusted=false} 返回 200；依赖超时/熔断
 * 仍由异常上抛 → {@code 504 + 5002}（design D6 的降级判定）。</p>
 */
@Service
public class SupplierProfileQuery {

    private final SqlSessionFactory sessionFactory;

    private final CreditReadPort creditReadPort;

    /**
     * @param sessionFactory  6 表共享的 MyBatis 工厂
     * @param creditReadPort  CRED 只读端口（本组测试注入 {@code FakeCreditReadPort}）
     */
    public SupplierProfileQuery(SqlSessionFactory sessionFactory, @Lazy CreditReadPort creditReadPort) {
        this.sessionFactory = sessionFactory;
        this.creditReadPort = creditReadPort;
    }

    /**
     * 查询供应商主页聚合。
     *
     * @param rawSupplierId 供应商编号（{@code s_} 前缀）
     * @return 供应商画像 + 信用构成 + 在售商品
     * @throws ReadFailureException {@code supplier_binding} 查无（{@code 404 + 3006}）
     */
    public SupplierProfileAggregate load(String rawSupplierId) {
        String supplierId = rawSupplierId == null ? "" : rawSupplierId.trim();
        if (supplierId.isEmpty()) {
            throw ReadFailureException.notFound("supplierId 为空");
        }

        List<ItemEntity> rows;
        try (SqlSession session = sessionFactory.openSession()) {
            if (session.getMapper(SupplierBindingMapper.class).countBySupplierId(supplierId) <= 0) {
                throw ReadFailureException.notFound("supplier_binding 查无 supplierId：" + supplierId);
            }
            rows = ItemPaging.allListedBySupplier(session.getMapper(ItemMapper.class), supplierId);
        }

        Optional<CreditProfile> credit = creditReadPort.findCreditProfile(supplierId);
        double creditScore = CreditScores.scoreOf(credit);
        RedBlackStatus redBlack = creditReadPort.findRedBlackStatus(supplierId);
        String category = rows.isEmpty() || rows.get(0).getCategory() == null
                ? ""
                : rows.get(0).getCategory();

        SupplierProfileSummary profile = new SupplierProfileSummary(
                supplierId,
                SupplierNames.masked(supplierId),
                category,
                creditScore,
                CreditScores.trusted(creditScore),
                redBlack.name(),
                rows.size());
        List<MarketItemSummary> items = rows.stream()
                .map(row -> toSummary(row, supplierId, creditScore))
                .toList();
        return new SupplierProfileAggregate(profile, CreditScores.dimsOf(credit), items);
    }

    private static MarketItemSummary toSummary(ItemEntity row, String supplierId, double creditScore) {
        return new MarketItemSummary(
                "item_" + row.getItemId(),
                row.getName(),
                row.getCategory(),
                row.getPrice(),
                row.getUnit(),
                supplierId,
                SupplierNames.masked(supplierId),
                creditScore,
                JsonColumnValues.imageKeys(row.getImageKeys()),
                row.getCreatedAt());
    }
}
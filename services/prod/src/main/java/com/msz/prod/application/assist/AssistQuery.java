package com.msz.prod.application.assist;

import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.support.CreditScores;
import com.msz.prod.application.support.ItemPaging;
import com.msz.prod.application.support.SupplierNames;
import com.msz.prod.pojo.bo.AssistCandidateSet;
import com.msz.prod.pojo.bo.AssistCandidateValue;
import com.msz.prod.pojo.dto.AssistRequestBody;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * 采购决策辅助用例（{@code POST /prod/assist}，契约 {@code AssistResult}）。
 *
 * <p><b>候选收敛</b>（task 6.5 / design D6 第 3 条）：只保留 {@code status=LISTED} 且 CRED 信用分
 * {@code >= 80} 的供应商；{@code trustOnly=true} 时再只留 {@code trusted}（信用分 {@code >= 85}）。</p>
 *
 * <p><b>不按 {@code traceComplete} 过滤</b>：C-09 裁剪后该值恒 {@code false}，若按它硬过滤候选会
 * 永远为空；候选照常输出 {@code traceComplete=false} 让前端如实展示。</p>
 *
 * <p><b>排序非竞价</b>（P-01）：按信用分降序、同分按 {@code supplierId} 升序；价格不参与任何加权，
 * 只在 {@code priceRange} 里如实展示在售价格区间（R-08：平台不代定价）。</p>
 *
 * <p><b>候选不足</b>：少于 {@link #MIN_CANDIDATES} 名时 {@code insufficient=true} 并给 {@code notice}，
 * 不硬凑、不伪造候选。</p>
 */
@Service
public class AssistQuery {

    /** 候选充足的最小数量（写入一处，避免视图层再判断）。 */
    public static final int MIN_CANDIDATES = 3;

    /** 候选不足提示文案（取契约示例）。 */
    public static final String INSUFFICIENT_NOTICE = "当前品类符合标准的在售供应商较少";

    private final SqlSessionFactory sessionFactory;

    private final CreditReadPort creditReadPort;

    /**
     * @param sessionFactory  6 表共享的 MyBatis 工厂
     * @param creditReadPort  CRED 只读端口（本组测试注入 {@code FakeCreditReadPort}）
     */
    public AssistQuery(SqlSessionFactory sessionFactory, @Lazy CreditReadPort creditReadPort) {
        this.sessionFactory = sessionFactory;
        this.creditReadPort = creditReadPort;
    }

    /**
     * 执行采购决策辅助。
     *
     * @param request 采购需求描述（可空字段；只做品类收敛，不解释预算/用量的金额语义）
     * @return 候选列表 + 是否不足 + 提示文案
     * @throws ReadFailureException 本用例当前不产生业务拒绝（保留签名以便后续策略扩展）
     */
    public AssistCandidateSet assist(AssistRequestBody request) {
        String category = request == null || request.category() == null
                ? ""
                : request.category().trim();
        boolean trustOnly = request != null && Boolean.TRUE.equals(request.trustOnly());

        List<ItemEntity> rows;
        try (SqlSession session = sessionFactory.openSession()) {
            rows = ItemPaging.allListed(session.getMapper(ItemMapper.class));
        }

        Map<String, List<ItemEntity>> bySupplier = new LinkedHashMap<>();
        for (ItemEntity row : rows) {
            if (!category.isEmpty() && !category.equals(row.getCategory())) {
                continue;
            }
            String supplierId = row.getSupplierId() == null ? "" : row.getSupplierId().trim();
            if (supplierId.isEmpty()) {
                continue;
            }
            bySupplier.computeIfAbsent(supplierId, ignored -> new ArrayList<>()).add(row);
        }

        List<AssistCandidateValue> candidates = new ArrayList<>();
        for (Map.Entry<String, List<ItemEntity>> entry : bySupplier.entrySet()) {
            String supplierId = entry.getKey();
            Optional<CreditProfile> credit = creditReadPort.findCreditProfile(supplierId);
            double creditScore = CreditScores.scoreOf(credit);
            if (!CreditScores.assistEligible(creditScore)) {
                continue;
            }
            boolean trusted = CreditScores.trusted(creditScore);
            if (trustOnly && !trusted) {
                continue;
            }
            List<ItemEntity> supplierItems = entry.getValue();
            candidates.add(new AssistCandidateValue(
                    supplierId,
                    SupplierNames.masked(supplierId),
                    creditScore,
                    CreditScores.dimsOf(credit),
                    trusted,
                    priceRangeOf(supplierItems),
                    false,
                    supplierItems.stream().map(item -> "item_" + item.getItemId()).toList()));
        }

        candidates.sort(Comparator.comparingDouble(AssistCandidateValue::creditScore).reversed()
                .thenComparing(AssistCandidateValue::supplierId,
                        Comparator.nullsLast(Comparator.naturalOrder())));
        boolean insufficient = candidates.size() < MIN_CANDIDATES;
        return new AssistCandidateSet(candidates, insufficient,
                insufficient ? INSUFFICIENT_NOTICE : null);
    }

    /** 只展示在售商品价格的最小~最大值（平台不代定价，也不做价格加权）。 */
    private static String priceRangeOf(List<ItemEntity> items) {
        BigDecimal min = null;
        BigDecimal max = null;
        String unit = "";
        for (ItemEntity item : items) {
            BigDecimal price = item.getPrice();
            if (price == null) {
                continue;
            }
            if (min == null || price.compareTo(min) < 0) {
                min = price;
            }
            if (max == null || price.compareTo(max) > 0) {
                max = price;
            }
            if (unit.isEmpty() && item.getUnit() != null && !item.getUnit().isBlank()) {
                unit = item.getUnit().trim();
            }
        }
        if (min == null) {
            return null;
        }
        String low = min.setScale(2, RoundingMode.HALF_UP).toPlainString();
        String high = max.setScale(2, RoundingMode.HALF_UP).toPlainString();
        String range = low.equals(high) ? "¥" + low : "¥" + low + "~" + high;
        return unit.isEmpty() ? range : range + "/" + unit;
    }
}
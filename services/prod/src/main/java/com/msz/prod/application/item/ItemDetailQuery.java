package com.msz.prod.application.item;

import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import com.msz.prod.application.support.CreditScores;
import com.msz.prod.application.support.JsonColumnValues;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierNames;
import com.msz.prod.pojo.bo.ItemDetailAggregate;
import com.msz.prod.pojo.bo.ItemSummary;
import com.msz.prod.pojo.bo.SupplierProfileSummary;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.util.Optional;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import com.msz.prod.repository.SupplierBindingMapper;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * 商品透明详情用例（{@code GET /prod/items/{itemId}}，契约 {@code ItemDetailResult}）。
 *
 * <p><b>聚合内容</b>：{@code item}（含存量 {@code batchId} / {@code reportKeys} / 图片键）+
 * {@code supplierProfile}（信用分经 CRED 只读、{@code trusted = creditScore >= 85}）。
 * {@code traceCode} / {@code riskNotice} 无权威数据源，<b>不构造、不输出</b>（design D6 第 4 条）。</p>
 *
 * <p><b>不存在</b>：{@code itemId} 形态非法或 {@code item} 表查无 → {@code 404 + 3006}
 * （契约该 operation 的 {@code 404}）。批量校验（批次存在性）已随 C-09 废弃，本用例只取存量值。</p>
 */
@Service
public class ItemDetailQuery {

    private final SqlSessionFactory sessionFactory;

    private final CreditReadPort creditReadPort;

    /**
     * @param sessionFactory  6 表共享的 MyBatis 工厂
     * @param creditReadPort  CRED 只读端口（本组测试注入 {@code FakeCreditReadPort}）
     */
    public ItemDetailQuery(SqlSessionFactory sessionFactory, @Lazy CreditReadPort creditReadPort) {
        this.sessionFactory = sessionFactory;
        this.creditReadPort = creditReadPort;
    }

    /**
     * 查询商品详情聚合。
     *
     * @param rawItemId 路径参数（契约形态 {@code item_<雪花>}）
     * @return 商品 + 供应商画像
     * @throws ReadFailureException 商品不存在或编号形态非法（{@code 404 + 3006}）
     */
    public ItemDetailAggregate detail(String rawItemId) {
        long itemId = parseItemId(rawItemId);
        ItemEntity row;
        long listedCount;
        /** 供应商 → CRED 主体号的映射结果（见下方 toCredSubject 注释）。 */
        String credSubjectId;
        try (SqlSession session = sessionFactory.openSession()) {
            ItemMapper mapper = session.getMapper(ItemMapper.class);
            row = mapper.selectById(itemId);
            if (row == null) {
                throw ReadFailureException.notFound("item 不存在：" + rawItemId);
            }
            listedCount = mapper.countBySupplierAndStatus(row.getSupplierId(), "LISTED");
            credSubjectId = toCredSubjectId(session, row.getSupplierId());
        }

        String supplierId = row.getSupplierId() == null ? "" : row.getSupplierId().trim();
        Optional<CreditProfile> credit = credSubjectId.isEmpty()
                ? Optional.empty()
                : creditReadPort.findCreditProfile(credSubjectId);
        double creditScore = CreditScores.scoreOf(credit);
        RedBlackStatus redBlack = supplierId.isEmpty()
                ? RedBlackStatus.NONE
                : creditReadPort.findRedBlackStatus(credSubjectId);

        ItemSummary item = new ItemSummary(
                "item_" + row.getItemId(),
                row.getName(),
                row.getCategory(),
                row.getPrice(),
                row.getUnit(),
                row.getSpec(),
                JsonColumnValues.imageKeys(row.getImageKeys()),
                JsonColumnValues.reportKeys(row.getReportKeys()),
                row.getBatchId(),
                supplierId,
                row.getStatus());
        SupplierProfileSummary supplier = new SupplierProfileSummary(
                supplierId,
                SupplierNames.masked(supplierId),
                row.getCategory(),
                creditScore,
                CreditScores.trusted(creditScore),
                redBlack.name(),
                (int) Math.min(listedCount, Integer.MAX_VALUE));
        return new ItemDetailAggregate(item, supplier);
    }


    /**
     * 供应商号 → CRED 主体号（联调发现的跨服务口径缺口）。
     *
     * <p>CRED 的主体号只认 {@code m_}（商户）/ {@code p_}（个人）/ 裸数字，前缀不匹配即
     * {@code 400 + 1002 参数格式错误}；而 PROD 的供应商号形如 {@code s_0001}。若直接把
     * {@code s_*} 传过去，商品详情与下单会被包成 {@code 504 + 5002}。
     * 这里按 {@code supplier_binding} 的生效绑定取 {@code account_id}，拼成 {@code m_<accountId>}
     * ——即「供应商归属哪个账户，就查哪个账户的信用」，不做前缀剥离，避免与真实商户号撞车。</p>
     *
     * @return 可传给 CRED 的主体号；无生效绑定时返回空串（按「该供应商无信用分」降级，不阻断详情）
     */
    private static String toCredSubjectId(SqlSession session, String supplierId) {
        String trimmed = supplierId == null ? "" : supplierId.trim();
        if (!trimmed.startsWith("s_")) {
            return trimmed;
        }
        return session.getMapper(SupplierBindingMapper.class).selectAllBySupplierId(trimmed).stream()
                .filter(binding -> "ACTIVE".equals(binding.getStatus()))
                .findFirst()
                .map(binding -> "m_" + binding.getAccountId())
                .orElse("");
    }

    private static long parseItemId(String rawItemId) {
        if (rawItemId == null || rawItemId.isBlank()) {
            throw ReadFailureException.notFound("itemId 为空");
        }
        String value = rawItemId.trim();
        if (value.startsWith("item_")) {
            value = value.substring("item_".length());
        }
        if (value.isEmpty()) {
            throw ReadFailureException.notFound("itemId 形态非法：" + rawItemId);
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            throw ReadFailureException.notFound("itemId 形态非法：" + rawItemId);
        }
    }
}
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
        try (SqlSession session = sessionFactory.openSession()) {
            ItemMapper mapper = session.getMapper(ItemMapper.class);
            row = mapper.selectById(itemId);
            if (row == null) {
                throw ReadFailureException.notFound("item 不存在：" + rawItemId);
            }
            listedCount = mapper.countBySupplierAndStatus(row.getSupplierId(), "LISTED");
        }

        String supplierId = row.getSupplierId() == null ? "" : row.getSupplierId().trim();
        // 主体号换算已收敛到 CreditReadPort 边界的唯一解析点（design D3 / 任务 3.2），
        // 本用例不再自拼 "m_" + accountId —— 该拼接已被 P-66 取证判为不等价。
        // 解析不出时端口返回 empty，下面按「无信用分」降级（creditScore=0 / trusted=false）。
        Optional<CreditProfile> credit = supplierId.isEmpty()
                ? Optional.empty()
                : creditReadPort.findCreditProfile(supplierId);
        double creditScore = CreditScores.scoreOf(credit);
        RedBlackStatus redBlack = supplierId.isEmpty()
                ? RedBlackStatus.NONE
                : creditReadPort.findRedBlackStatus(supplierId);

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
package com.msz.prod.application.inquiry;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.prod.application.item.ItemIdText;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.InquiryCreated;
import com.msz.prod.pojo.dto.InquiryCreateBody;
import com.msz.prod.pojo.entity.InquiryEntity;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.InquiryMapper;
import com.msz.prod.repository.ItemMapper;
import com.msz.prod.repository.SupplierBindingMapper;
import java.time.Instant;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 询价创建用例（{@code POST /prod/inquiries}，契约 {@code InquiryResult}）。
 *
 * <p><b>落库口径</b>：{@code inquiry} 单表（不分片）；{@code inquiry_id} 取全局号源拼
 * {@code inq_} 前缀，{@code status} 固定 {@code PENDING}、{@code responded_at} 为空
 * （本变更无回应写入口，D2 = A2）。</p>
 *
 * <p><b>被询价对象存在性（{@code 3006}）</b>：{@code supplierId} 按 {@code supplier_binding}
 * 计数判定（未入驻即不存在）；{@code itemId} 先按契约形态解析，再按本地 {@code item} 表点查。
 * 两者可同时提供；均缺省时按契约只校验 {@code content}（{@code InquiryRequest.required}
 * 只有 {@code content}）。</p>
 *
 * <p><b>失败不落库</b>：内容/可选字段/存在性校验全部在 insert 之前完成，异常即不提交。</p>
 */
@Service
public class InquiryFlow {

    private final SqlSessionFactory sessionFactory;

    private final IdGenerator idGenerator;

    /**
     * @param sessionFactory 6 表共享的 MyBatis 工厂
     * @param idGenerator    公共发号端口（生产 Bean 为 {@code infrastructure/idgen/ProdIdGenerator}）
     */
    public InquiryFlow(SqlSessionFactory sessionFactory, IdGenerator idGenerator) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
    }

    /**
     * 创建询价（{@code createdAt} 取当前时刻）。
     *
     * @param accountId ACC 账户号（来自 {@code X-User-Id}）
     * @param body      请求体
     * @return {@code inquiryId} + {@code status=PENDING}
     * @throws ProdBusinessException 参数 1002/1003、对象不存在 3006
     */
    public InquiryCreated create(long accountId, InquiryCreateBody body) {
        return create(accountId, body, Instant.now());
    }

    /**
     * 创建询价（可注入受理时刻，供固定时间断言）。
     *
     * @param accountId ACC 账户号
     * @param body      请求体
     * @param now       受理时刻
     * @return 询价结果
     */
    public InquiryCreated create(long accountId, InquiryCreateBody body, Instant now) {
        if (body == null) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "请求体为空");
        }
        String content = InquiryRules.requireContent(body.content());
        String quantity = InquiryRules.optionalText(body.quantity(), "quantity");
        String budget = InquiryRules.optionalText(body.budget(), "budget");
        String supplierId = InquiryRules.optionalId(body.supplierId());
        String itemId = InquiryRules.optionalId(body.itemId());
        Instant createdAt = Objects.requireNonNull(now, "now");

        try (SqlSession session = sessionFactory.openSession()) {
            if (supplierId != null) {
                requireSupplierRegistered(session, supplierId);
            }
            if (itemId != null) {
                itemId = requireItemExists(session, itemId);
            }

            String inquiryId = InquiryRules.PREFIX + idGenerator.nextId(InquiryRules.BIZ_TAG);
            InquiryEntity row = new InquiryEntity();
            row.setInquiryId(inquiryId);
            row.setAccountId(accountId);
            row.setSupplierId(supplierId);
            row.setItemId(itemId);
            row.setContent(content);
            row.setQuantity(quantity);
            row.setBudget(budget);
            row.setStatus(InquiryRules.PENDING);
            row.setRespondedAt(null);
            row.setCreatedAt(createdAt);

            int affected = session.getMapper(InquiryMapper.class).insert(row);
            if (affected != 1) {
                throw new ProdBusinessException(ErrorCode.INTERNAL_ERROR,
                        "询价落库未生效：affected=" + affected);
            }
            session.commit();
            return new InquiryCreated(inquiryId, InquiryRules.PENDING);
        }
    }

    /** {@code supplier_binding} 计数：未入驻的供应商与被询价对象不存在同义（3006）。 */
    private static void requireSupplierRegistered(SqlSession session, String supplierId) {
        long bound = session.getMapper(SupplierBindingMapper.class).countBySupplierId(supplierId);
        if (bound <= 0) {
            throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                    "询价供应商未入驻：" + supplierId);
        }
    }

    /** 商品存在性：形态非法或查无 → 3006；落库存契约形态 {@code item_<雪花>}。 */
    private static String requireItemExists(SqlSession session, String rawItemId) {
        long itemId = ItemIdText.parse(rawItemId);
        ItemEntity item = session.getMapper(ItemMapper.class).selectById(itemId);
        if (item == null) {
            throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                    "询价商品不存在：" + rawItemId);
        }
        return ItemIdText.of(itemId);
    }
}
package com.msz.prod.application.review;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.item.ItemIdText;
import com.msz.prod.application.port.ItemEvidencePort;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.domain.ItemStatus;
import com.msz.prod.domain.ItemStatusMachine;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemDelistOutcome;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 主动下架用例（{@code POST /prod/items/{itemId}/delist}，契约 {@code DelistResult}）。
 *
 * <p><b>归属</b>：{@code supplier_id} 只来自 {@link SupplierBindingResolver#resolve(long)}
 * （{@code X-User-Id → supplier_binding.supplier_id}，仅 {@code ACTIVE} 生效）；无绑定 →
 * {@code 403 + 2002}；商品不属于本人供应商 → {@code 403 + 2002}（不泄露商品归属）。</p>
 *
 * <p><b>状态机</b>：只有 {@code LISTED → DELISTED} 合法；重复下架/非在售 → {@code 3007}。
 * 下架是「置状态 + 留痕」，<b>不物理删除行</b>，{@code delisted_at} 与
 * {@code delist_reason} 留痕。</p>
 *
 * <p><b>留痕</b>：业务行更新后、提交前追加存证（{@link ItemEvidencePort}），失败即不提交。</p>
 */
@Service
public class ItemDelistFlow {

    /** 主动下架的留痕原因（契约该 operation 无请求体，原因由服务端固定口径给出）。 */
    public static final String DELIST_REASON = "供应商主动下架";

    private final SqlSessionFactory sessionFactory;

    private final SupplierBindingResolver ownershipResolver;

    private final ItemEvidencePort evidencePort;

    /**
     * @param sessionFactory    6 表共享的 MyBatis 工厂
     * @param ownershipResolver 归属解析链（唯一落点）
     * @param evidencePort      留痕端口
     */
    public ItemDelistFlow(SqlSessionFactory sessionFactory,
                          SupplierBindingResolver ownershipResolver,
                          ItemEvidencePort evidencePort) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
        this.ownershipResolver = Objects.requireNonNull(ownershipResolver, "ownershipResolver");
        this.evidencePort = Objects.requireNonNull(evidencePort, "evidencePort");
    }

    /**
     * 主动下架本人商品。
     *
     * @param accountId ACC 账户号（控制器从 {@code X-User-Id} 取出）
     * @param rawItemId 路径参数（{@code item_<雪花>}）
     * @return 商品号 + {@code DELISTED} + 下架时间
     * @throws ProdBusinessException 2002 无绑定/他人商品 / 3006 不存在 / 3007 状态不允许
     */
    public ItemDelistOutcome delist(long accountId, String rawItemId) {
        Optional<String> bound = ownershipResolver.resolve(accountId);
        if (bound.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.FORBIDDEN,
                    "越权：当前账号未绑定供应商，不能下架商品");
        }
        String supplierId = bound.get();
        long itemId = ItemIdText.parse(rawItemId);
        String itemIdText = ItemIdText.of(itemId);
        Instant now = Instant.now();

        try (SqlSession session = sessionFactory.openSession()) {
            ItemMapper mapper = session.getMapper(ItemMapper.class);
            ItemEntity row = mapper.selectById(itemId);
            if (row == null) {
                throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                        "商品不存在：" + rawItemId);
            }
            if (!supplierId.equals(row.getSupplierId())) {
                throw new ProdBusinessException(ErrorCode.FORBIDDEN,
                        "越权：商品不属于当前供应商，不能下架");
            }
            ItemStatus current = ItemStatus.parseStored(row.getStatus());
            ItemStatusMachine.transit(current, ItemStatus.DELISTED);

            int affected = mapper.delist(itemId, now, DELIST_REASON, now);
            if (affected != 1) {
                throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                        "商品不在 LISTED，下架未生效：" + rawItemId);
            }
            evidencePort.append(new ItemEvidencePort.EvidenceRecord(
                    itemIdText,
                    ItemStatus.DELISTED.name(),
                    row.getReviewedAt(),
                    row.getReviewedBy(),
                    now,
                    DELIST_REASON), now);
            session.commit();

            return new ItemDelistOutcome(itemIdText, ItemStatus.DELISTED.name(), now);
        }
    }
}
package com.msz.prod.application.item;

import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.pojo.bo.ItemSkuList;
import com.msz.prod.pojo.bo.SkuSummary;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.pojo.entity.SkuEntity;
import com.msz.prod.repository.ItemMapper;
import com.msz.prod.repository.SkuMapper;
import java.util.ArrayList;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 商品规格列表用例（PRD-4，{@code GET /prod/items/{itemId}/skus}，契约 {@code SkuList}）。
 *
 * <p><b>数据来源</b>：价格与库存只从 {@code sku} 表取（{@code er.md} §6.8），
 * <b>不用 {@code item.price} 冒充规格价</b>、不本地拼 {@code skuId}；{@code available}
 * 由服务端按 {@code stock > 0} 派生（契约明文要求，前端 MUST NOT 自行计算）。</p>
 *
 * <p><b>商品不存在 / 编号形态非法</b>：{@code 404 + 3006}（契约该 operation 的 {@code 404}）；
 * 商品存在但没有规格行时返回 {@code skus=[]} 的合法空列表，不臆造 SKU。</p>
 *
 * <p><b>不分页</b>（D3）：规格数量有限，全量返回；与秒杀活动库存是两套账（D22），
 * 本用例只读普通库存 {@code sku.stock}，不读 {@code seckill_sku}。</p>
 */
@Service
public class ItemSkuQuery {

    private final SqlSessionFactory sessionFactory;

    /**
     * @param sessionFactory 7 表共享的 MyBatis 工厂
     */
    public ItemSkuQuery(SqlSessionFactory sessionFactory) {
        this.sessionFactory = sessionFactory;
    }

    /**
     * 查询商品全部规格（不分页）。
     *
     * @param rawItemId 路径参数（契约形态 {@code item_<雪花>}）
     * @return 商品号 + 全量规格
     * @throws ReadFailureException 商品不存在或编号形态非法（{@code 404 + 3006}）
     */
    public ItemSkuList list(String rawItemId) {
        long itemId = ItemIdText.parse(rawItemId);
        ItemEntity item;
        List<SkuEntity> rows;
        try (SqlSession session = sessionFactory.openSession()) {
            ItemMapper itemMapper = session.getMapper(ItemMapper.class);
            item = itemMapper.selectById(itemId);
            if (item == null) {
                throw ReadFailureException.notFound("item 不存在：" + rawItemId);
            }
            rows = session.getMapper(SkuMapper.class).selectByItemId(itemId);
        }
        List<SkuSummary> skus = new ArrayList<>(rows == null ? 0 : rows.size());
        if (rows != null) {
            for (SkuEntity row : rows) {
                skus.add(new SkuSummary(
                        "sku_" + row.getSkuId(),
                        row.getSpec() == null ? "" : row.getSpec(),
                        row.getPrice(),
                        row.getStock(),
                        row.getStock() > 0));
            }
        }
        return new ItemSkuList(ItemIdText.of(itemId), List.copyOf(skus));
    }
}
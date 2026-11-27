package com.msz.prod.application.recommend;

import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.support.ItemPaging;
import com.msz.prod.application.support.JsonColumnValues;
import com.msz.prod.application.support.SupplierNames;
import com.msz.prod.pojo.bo.RecommendItem;
import com.msz.prod.pojo.bo.RecommendSnapshot;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;

/**
 * 推荐快照的生成器（design D8）：定时任务（9.1）与冷启动懒加载（9.2）共用同一段生成逻辑，
 * 避免「定时生成」与「现场兜底」两套排序口径。
 *
 * <p><b>候选口径</b>（D8 冷启动原文）：{@code status=LISTED} + 信用分可用，<b>不按溯源完整过滤</b>
 * （C-09 裁剪后 {@code traceComplete} 恒 false，按它过滤会把候选清空，design D6 第 3 条）。
 * CRED 明确 404（{@link Optional#empty()}）的供应商按「未评级」处理、不进入推荐；CRED 超时 /
 * 熔断直接上抛（{@code 504}+{@code 5002}），<b>不产出半成品快照</b>。</p>
 *
 * <p><b>排序</b>：非竞价、信用加权（P-01）——只按 {@code creditScore} 降序，同分按 {@code itemId}
 * 升序稳定；价格、广告位、用户行为<b>不参与</b>权重与排序（R-07 不做行为画像，本类不接收任何
 * 用户/画像入参）。</p>
 *
 * <p><b>数据访问</b>：沿用组 6 的 {@link ItemPaging#allListed}（{@code repository/**} 不在本组写域，
 * 不新增检索 SQL），筛选与排序在应用层完成；每个供应商在一次生成内只读一次信用分。</p>
 */
@Component
public class RecommendSnapshotBuilder {

    private static final Logger log = LoggerFactory.getLogger(RecommendSnapshotBuilder.class);

    private final SqlSessionFactory sessionFactory;

    private final CreditReadPort creditReadPort;

    /**
     * @param sessionFactory  6 表共享的 MyBatis 工厂（由 {@code config/ShardingConfiguration} 装配）
     * @param creditReadPort  CRED 只读端口（生产实现落任务 10.1；本组测试注入 {@code FakeCreditReadPort}）
     */
    public RecommendSnapshotBuilder(SqlSessionFactory sessionFactory, @Lazy CreditReadPort creditReadPort) {
        this.sessionFactory = sessionFactory;
        this.creditReadPort = creditReadPort;
    }

    /**
     * 生成指定版本的快照（纯计算 + 一次只读查询，不写 Redis）。
     *
     * @param version 版本号（{@code yyyyMMdd}，由 {@link RecommendClock} 给出）
     * @return 该版本的快照（可能为空列表：数据不足时也是合法快照）
     * @throws RuntimeException CRED / DB 读取失败（由调用方决定「保留上一版」或上抛 5002）
     */
    public RecommendSnapshot build(String version) {
        List<ItemEntity> rows;
        try (SqlSession session = sessionFactory.openSession()) {
            rows = ItemPaging.allListed(session.getMapper(ItemMapper.class));
        }

        Map<String, Optional<CreditProfile>> credits = new HashMap<>();
        List<RecommendItem> items = new ArrayList<>(rows.size());
        for (ItemEntity row : rows) {
            String supplierId = trimToEmpty(row.getSupplierId());
            if (supplierId.isEmpty()) {
                continue;
            }
            Optional<CreditProfile> profile = credits.computeIfAbsent(supplierId,
                    creditReadPort::findCreditProfile);
            if (profile.isEmpty()) {
                // 「无信用分」不入推荐：creditScore 是契约必填，未评级供应商没有可信分数可渲染
                continue;
            }
            items.add(new RecommendItem(
                    itemIdOf(row.getItemId()),
                    row.getName(),
                    row.getCategory(),
                    row.getPrice(),
                    row.getUnit(),
                    supplierId,
                    SupplierNames.masked(supplierId),
                    profile.get().creditScore(),
                    JsonColumnValues.imageKeys(row.getImageKeys())));
        }

        items.sort(creditWeightedOrder());
        log.info("生成推荐快照 version={} 候选行={} 入选={}（非竞价、信用加权；无行为画像）",
                version, rows.size(), items.size());
        return new RecommendSnapshot(version, items);
    }

    /** 信用加权排序：信用分降序 → {@code itemId} 升序（同分稳定，结果可复现）。 */
    private static Comparator<RecommendItem> creditWeightedOrder() {
        return Comparator.comparingDouble(RecommendItem::creditScore).reversed()
                .thenComparing(RecommendItem::itemId,
                        Comparator.nullsLast(Comparator.naturalOrder()));
    }

    /** 商品号形态：{@code item_<bigint>}（与选品广场 {@code MarketItemSummary} 同口径）。 */
    private static String itemIdOf(long itemId) {
        return "item_" + itemId;
    }

    private static String trimToEmpty(String value) {
        return value == null ? "" : value.trim();
    }
}
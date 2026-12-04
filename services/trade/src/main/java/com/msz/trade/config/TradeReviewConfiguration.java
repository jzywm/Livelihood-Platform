package com.msz.trade.config;

import com.msz.common.idgen.IdGenerator;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.application.order.OrderWriteIdempotency;
import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.review.ItemReviewQueryService;
import com.msz.trade.application.review.ReviewCommandService;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.TradeReviewDao;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 互评与单品评价内部读的装配点（任务 7.1 / 7.2；design D2 / D12 / Ruling 1~4）。
 *
 * <p><b>为什么独立一个配置类</b>：{@link ReviewCommandService} 需要 {@link CredScorePort}
 * （best-effort 出口）与 {@link IdGenerator}，{@link ItemReviewQueryService} 只需
 * {@link TradeReviewDao}；把两者塞进订单写链路配置会让「下单」的装配图多出两个与下单无关的依赖，
 * 评审时看不出边界。数据源 Mapper / DAO 仍由 {@link TradeShardingConfiguration} 统一提供，
 * 本类<b>不</b>新建 SqlSessionFactory。</p>
 *
 * <p><b>全部 Bean 标 {@link ConditionalOnMissingBean}</b>：与 {@code TradeOrderConfiguration} 同口径，
 * 测试可注册同类型替身而不出现两个候选。</p>
 */
@Configuration(proxyBeanMethods = false)
public class TradeReviewConfiguration {

    /**
     * 交易互评写用例（7.1）。
     *
     * @param orderDao       订单月表（定位订单、取双方与商品号）
     * @param monthLocator   现有月表目录
     * @param tradeReviewDao 互评表（唯一键兜底重复互评）
     * @param credScorePort  CRED 评分事件（best-effort）
     * @param idGenerator    互评号雪花 / 号段号源
     * @param orderWriteIdempotency 互评写操作幂等闸门（任务 4.1；作用域 orderId + review）
     * @return 互评写用例
     */
    @Bean
    @ConditionalOnMissingBean(ReviewCommandService.class)
    public ReviewCommandService reviewCommandService(OrderDao orderDao,
                                                     OrderMonthLocator monthLocator,
                                                     TradeReviewDao tradeReviewDao,
                                                     CredScorePort credScorePort,
                                                     IdGenerator idGenerator,
                                                     OrderWriteIdempotency orderWriteIdempotency) {
        return new ReviewCommandService(orderDao, monthLocator, tradeReviewDao, credScorePort,
                idGenerator, orderWriteIdempotency);
    }

    /**
     * 单品评价内部读用例（7.2）。
     *
     * @param tradeReviewDao 互评表（按 {@code item_id} 聚合）
     * @return 评价聚合用例
     */
    @Bean
    @ConditionalOnMissingBean(ItemReviewQueryService.class)
    public ItemReviewQueryService itemReviewQueryService(TradeReviewDao tradeReviewDao) {
        return new ItemReviewQueryService(tradeReviewDao);
    }
}
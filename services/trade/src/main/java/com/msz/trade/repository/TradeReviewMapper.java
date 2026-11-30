package com.msz.trade.repository;

import com.msz.trade.pojo.entity.TradeReviewEntity;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code trade_review} 表注解式 Mapper：对应 {@code services/trade/docs/er.md} §6.6 数据字典 /
 * §7.6 表设计说明书（交易互评，<b>暂不分片</b>）。
 *
 * <p>不分片，故<b>不标</b> {@code @ShardingKey}（该注解只声明月表路由的分片键，er.md §5.2 把
 * {@code trade_review} 定为「暂不分片，预留 order_id + created_at」）；SQL 写物理表名
 * {@code trade_review}，不经过月表拦截器改写。</p>
 *
 * <p><b>唯一键语义</b>：{@code UNIQUE KEY uk_order_reviewer(order_id, reviewer_id)} —— 每单每方至多
 * 一条，命中时 {@code insert} 抛 {@code org.apache.ibatis.exceptions.PersistenceException}（cause 为
 * MySQL 唯一键冲突），由互评用例翻 3007（spec.md「重复互评
 * 被拒」）。索引：{@code idx_order(order_id)}、{@code idx_reviewee(reviewee_id, created_at)}、
 * {@code idx_item_created(item_id, created_at)}（商品维度评价聚合，7.2 内部读）。</p>
 */
public interface TradeReviewMapper {

    /** er.md §6.6 的 8 列 + 父 agent 裁决增补的 {@code item_id}，显式列清单（禁 {@code SELECT *}）。 */
    String COLUMNS = "review_id, order_id, item_id, reviewer_id, reviewee_id, rating, comment, "
            + "evidence_keys, created_at";

    /** 互评落库；{@code uk_order_reviewer} 命中 → 调用方翻 3007。 */
    @Insert("INSERT INTO trade_review (review_id, order_id, item_id, reviewer_id, reviewee_id, rating, "
            + "comment, evidence_keys, created_at) VALUES (#{reviewId}, #{orderId}, #{itemId}, #{reviewerId}, "
            + "#{revieweeId}, #{rating}, #{comment}, #{evidenceKeys}, #{createdAt})")
    int insert(TradeReviewEntity review);

    /** 同方互评判定（{@code uk_order_reviewer} 两列等值）；无记录返回 {@code null}。 */
    @Select("SELECT " + COLUMNS + " FROM trade_review WHERE order_id = #{orderId} "
            + "AND reviewer_id = #{reviewerId}")
    TradeReviewEntity selectByOrderIdAndReviewer(@Param("orderId") long orderId,
                                                 @Param("reviewerId") long reviewerId);

    /** 同方互评计数（幂等/重复判定用，避免为了判存在而取整行）。 */
    @Select("SELECT COUNT(*) FROM trade_review WHERE order_id = #{orderId} AND reviewer_id = #{reviewerId}")
    long countByOrderIdAndReviewer(@Param("orderId") long orderId,
                                   @Param("reviewerId") long reviewerId);

    /** 订单维度互评单页（{@code idx_order}；时间倒序）。 */
    @Select("SELECT " + COLUMNS + " FROM trade_review WHERE order_id = #{orderId} "
            + "ORDER BY created_at DESC, review_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<TradeReviewEntity> selectPageByOrderId(@Param("orderId") long orderId,
                                                @Param("limit") int limit,
                                                @Param("offset") int offset);

    /** 订单维度互评总数（内部评价读的 reviewCount）。 */
    @Select("SELECT COUNT(*) FROM trade_review WHERE order_id = #{orderId}")
    long countByOrderId(@Param("orderId") long orderId);

    /**
     * 商品维度互评单页（{@code idx_item_created} 左前缀 {@code item_id}，时间倒序）：
     * 7.2 {@code GET /trade/internal/items/{itemId}/reviews} 的列表口径。
     */
    @Select("SELECT " + COLUMNS + " FROM trade_review WHERE item_id = #{itemId} "
            + "ORDER BY created_at DESC, review_id DESC LIMIT #{limit} OFFSET #{offset}")
    List<TradeReviewEntity> selectPageByItemId(@Param("itemId") String itemId,
                                               @Param("limit") int limit,
                                               @Param("offset") int offset);

    /** 商品维度互评总数（内部评价读的 {@code reviewCount}；无评价返回 0，不返回 404）。 */
    @Select("SELECT COUNT(*) FROM trade_review WHERE item_id = #{itemId}")
    long countByItemId(@Param("itemId") String itemId);

    /**
     * 商品维度好评数（{@code rating >= 4}）：内部评价读 {@code positiveRate} 的分子。
     *
     * <p>为什么单独一条 COUNT 而不在应用层翻页统计：好评率是<b>全量</b>口径（不受分页影响），
     * 而分页列表只返回当前页；用 {@code rating >= 4} 下推到 SQL 才能与 {@code COUNT(*)} 同源。</p>
     */
    @Select("SELECT COUNT(*) FROM trade_review WHERE item_id = #{itemId} AND rating >= 4")
    long countPositiveByItemId(@Param("itemId") String itemId);
}
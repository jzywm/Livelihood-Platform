package com.msz.trade.application.review;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.entity.TradeReviewEntity;
import com.msz.trade.pojo.vo.ItemReviewPageView;
import com.msz.trade.pojo.vo.ItemReviewView;
import com.msz.trade.repository.TradeReviewDao;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 单品评价内部读用例（任务 7.2；spec「单商品评价内部读通道」/ Ruling 4）。
 *
 * <p><b>响应形状</b>：与 PROD 契约 {@code ItemReviewPage} 逐字段同形（{@code itemId} /
 * {@code reviewCount} / {@code positiveRate} / {@code page} / {@code pageSize} / {@code total} /
 * {@code items}），PROD 侧直传不二次映射。字段名刻意不用公共 {@code PageResult} 的 {@code list}。</p>
 *
 * <h2>聚合口径（Ruling 4）</h2>
 * <ul>
 *   <li>{@code reviewCount} = 该 {@code item_id} 的评价总数（全量，不受分页影响）；</li>
 *   <li>{@code total} 与之同源（分页口径），保证两者恒等；</li>
 *   <li>{@code positiveRate} = {@code rating >= 4} 的占比，<b>字符串</b>固定四位小数
 *       （{@code HALF_UP}，如 {@code "0.8125"}）；<b>无评价 → {@code "0.0000"}</b>，
 *       不是 {@code null}、不是 {@code "0"}；</li>
 *   <li>无评价（含商品从未被评价 / 商品号不存在）：{@code reviewCount=0}、{@code items=[]}、
 *       {@code total=0}，HTTP {@code 200} —— 不返回 4xx/5xx（spec 原文「取不到就是没有」）；</li>
 *   <li>分页：{@code page} 从 1 起、{@code pageSize} 缺省 20 上限 100（openapi {@code Page} /
 *       {@code PageSize}），越界按既有夹紧口径处理（不另造 4xx）。</li>
 * </ul>
 *
 * <p><b>{@code buyerNameMasked}</b>：本服务没有 ACC 昵称读通道，{@code trade_review} 也没有昵称列；
 * 按「不透出真名/完整账号」的要求，取<b>评价方账号尾两位</b>脱敏为 {@code 用户***NN}
 * （R-03；具体取值见 {@link #maskReviewer(long)}，不查询任何其它服务）。</p>
 */
public class ItemReviewQueryService {

    /** 分页默认与上限（_common {@code ApiConventions}，与 openapi 逐字一致）。 */
    static final int DEFAULT_PAGE = 1;
    static final int DEFAULT_PAGE_SIZE = 20;
    static final int MAX_PAGE_SIZE = 100;

    /** 好评阈值（Ruling 4：{@code rating >= 4} 计为好评分）。 */
    static final int POSITIVE_RATING_THRESHOLD = 4;

    /** 好评率小数位（Ruling 4：0~1 四位小数字符串）。 */
    static final int POSITIVE_RATE_SCALE = 4;

    private static final Logger log = LoggerFactory.getLogger(ItemReviewQueryService.class);

    private final TradeReviewDao tradeReviewDao;

    /**
     * @param tradeReviewDao 互评表（不分片；按 {@code idx_item_created} 聚合）
     */
    public ItemReviewQueryService(TradeReviewDao tradeReviewDao) {
        this.tradeReviewDao = Objects.requireNonNull(tradeReviewDao, "tradeReviewDao");
    }

    /**
     * 单品评价聚合页（{@code GET /trade/internal/items/{itemId}/reviews}）。
     *
     * @param itemId   商品编号（PROD 商品号，逻辑关联、不做外键）
     * @param page     页码（从 1 起；越界夹紧）
     * @param pageSize 每页条数（1~100；越界夹紧）
     * @return 与 PROD {@code ItemReviewPage} 同形的聚合（无评价时为空聚合）
     * @throws TradeBusinessException 商品号为空 → {@code 400 + 1001}（路径非法，不返回 404）
     */
    public ItemReviewPageView page(String itemId, int page, int pageSize) {
        String normalizedItemId = normalizeItemId(itemId);
        int effectivePage = page < DEFAULT_PAGE ? DEFAULT_PAGE : page;
        int effectiveSize = pageSize < 1 ? DEFAULT_PAGE_SIZE : Math.min(pageSize, MAX_PAGE_SIZE);
        long offset = (long) (effectivePage - 1) * effectiveSize;
        int safeOffset = (int) Math.min(offset, Integer.MAX_VALUE);

        long total = tradeReviewDao.countByItemId(normalizedItemId);
        List<ItemReviewView> items;
        if (total == 0) {
            items = List.of();
        } else {
            List<TradeReviewEntity> rows = tradeReviewDao.selectPageByItemId(
                    normalizedItemId, effectiveSize, safeOffset);
            items = new ArrayList<>(rows.size());
            for (TradeReviewEntity row : rows) {
                items.add(toView(row));
            }
        }
        long positive = total == 0 ? 0 : tradeReviewDao.countPositiveByItemId(normalizedItemId);
        int reviewCount = (int) Math.min(total, Integer.MAX_VALUE);
        String rate = positiveRate(positive, total);
        if (rowsMissing(total, items, safeOffset)) {
            log.warn("单品评价聚合读到的列表与总数不一致（可能并发新增/删除）itemId={} total={} pageSize={} offset={}",
                    normalizedItemId, total, effectiveSize, safeOffset);
        }
        return new ItemReviewPageView(normalizedItemId, reviewCount, rate, effectivePage, effectiveSize, total,
                List.copyOf(items));
    }

    /** {@code total>0} 但首页却空：可能是并发删除，记 WARN 便于排查，但不改口径。 */
    private static boolean rowsMissing(long total, List<ItemReviewView> items, int offset) {
        return total > 0 && items.isEmpty() && offset == 0;
    }

    /** 商品号：空白 → {@code 400 + 1001}；只去首尾空白，不做其它改写（PROD 商品号原样）。 */
    static String normalizeItemId(String itemId) {
        if (itemId == null || itemId.isBlank()) {
            throw new TradeBusinessException(ErrorCode.PARAM_MISSING, "缺少 itemId");
        }
        return itemId.trim();
    }

    /**
     * 好评率：{@code positive / total}，四位小数、{@code HALF_UP}；{@code total=0} → {@code "0.0000"}。
     *
     * <p><b>为什么用 {@link BigDecimal}</b>：{@code double} 在 0.8125 这类值上虽可精确表示，但
     * 13/16、7/9 之类的占比会在第 16 位产生噪声，字符串口径要求「同一数值在 PROD 展示与 ASSIST
     * 贝叶斯平滑之间不抖动」（openapi {@code positiveRate} 描述）。</p>
     */
    static String positiveRate(long positive, long total) {
        BigDecimal rate = total <= 0
                ? BigDecimal.ZERO
                : BigDecimal.valueOf(positive)
                        .divide(BigDecimal.valueOf(total), POSITIVE_RATE_SCALE, RoundingMode.HALF_UP);
        return rate.setScale(POSITIVE_RATE_SCALE, RoundingMode.HALF_UP).toPlainString();
    }

    /**
     * 评价方账号脱敏：{@code 用户***NN}（账号尾两位）。
     *
     * <p>本服务无 ACC 昵称读通道，契约又要求 {@code buyerNameMasked} 非空且「不透出真名」，
     * 故按账号尾号做确定性脱敏；不查询 ACC，也不把完整账号写进响应。</p>
     */
    static String maskReviewer(long reviewerId) {
        String digits = Long.toString(Math.abs(reviewerId));
        String tail = digits.length() <= 2 ? digits : digits.substring(digits.length() - 2);
        return "用户***" + tail;
    }

    private static ItemReviewView toView(TradeReviewEntity row) {
        String content = row.getComment() == null ? "" : row.getComment();
        return new ItemReviewView(
                ReviewCommandService.REVIEW_ID_PREFIX + row.getReviewId(),
                OrderNumbers.toApi(row.getOrderId()),
                row.getRating(),
                content,
                maskReviewer(row.getReviewerId()),
                row.getCreatedAt());
    }
}
package com.msz.trade.application.review;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.trade.application.order.OrderActor;
import com.msz.trade.application.order.OrderLocator;
import com.msz.trade.application.order.OrderMonthLocator;
import com.msz.trade.application.order.OrderNumbers;
import com.msz.trade.application.order.OrderWriteIdempotency;
import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.ReviewScoreCommand;
import com.msz.trade.domain.support.TradeBusinessException;
import com.msz.trade.pojo.dto.TradeReviewBody;
import com.msz.trade.pojo.entity.OrderEntity;
import com.msz.trade.pojo.entity.TradeReviewEntity;
import com.msz.trade.repository.OrderDao;
import com.msz.trade.repository.TradeReviewDao;
import java.math.BigDecimal;
import java.sql.SQLIntegrityConstraintViolationException;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 交易互评写用例（任务 7.1；spec「交易互评与信用联动」「买卖双方权限边界」/ Ruling 1~3）。
 *
 * <h2>判定顺序与错误码</h2>
 * <ol>
 *   <li><b>订单定位</b>：{@link OrderLocator} 逐月点查；查无 → {@code 404 + 3006}；</li>
 *   <li><b>仅交易双方本人</b>：非买家也非卖家 → {@code 403 + 2002}（监管角色同样不放行，
 *       spec 原文）；</li>
 *   <li><b>仅 {@code COMPLETED}</b>：其余状态 → {@code 422 + 3007}（未完成/已退款/已关闭同一口径），
 *       且不写任何行；</li>
 *   <li><b>重复互评</b>：同一 {@code (order_id, reviewer_id)} 第二次 → {@code 422 + 3007}，
 *       由 {@code uk_order_reviewer} 兜底（DB 唯一键是最终事实，不靠「先查后写」）；</li>
 *   <li><b>评分</b>：1~5，越界 / 缺失 → {@code 400 + 1002}（Bean Validation + 本类防御性复校）。</li>
 * </ol>
 *
 * <h2>写入与信用联动（Ruling 2 / 3 / P-38）</h2>
 * <p>先提交互评行，再 best-effort 上报 CRED：{@code source=TRADE}、{@code eventType=TRADE_REVIEW}
 * 由 {@link CredScorePort} 实现写死，{@code bizId} 取互评号（{@code trev_} 前缀），
 * {@code subjectId} 取被评价方，{@code subjectType} 按被评价方角色：
 * 被评价方是卖家 → {@code MERCHANT}，是买家 → {@code PERSON}（CRED {@code SubjectType} 枚举拼写）。
 * 上报失败<b>只记 WARN、不回滚、不 5xx</b>（{@code P-25}）。</p>
 *
 * <p><b>{@code points} 量纲（{@code P-38} 定档前唯一口径）</b>：{@code rating >= 4 → +5}、
 * {@code == 3 → 0}、{@code <= 2 → -5}，集中在 {@link #pointsOf(int)} 一处，定档后只改这一处。</p>
 *
 * <p><b>{@code item_id} 冗余</b>：互评行冗余订单的商品号（{@code trade_review.item_id}，
 * design D2 实现回注），供 7.2 按商品聚合；跨月 {@code order} 表 JOIN 被 er.md §5.3 禁止。</p>
 */
public class ReviewCommandService {

    /** 互评号 API 前缀（Ruling 2：{@code "trev_" + review_id}；er.md §5.4 / V1 注释同口径）。 */
    public static final String REVIEW_ID_PREFIX = "trev_";

    /** 订单状态：只有 {@code COMPLETED} 可互评（spec 原文）。 */
    static final String STATUS_COMPLETED = "COMPLETED";

    /** CRED 主体类型（{@code SubjectType} 枚举拼写，逐字一致）。 */
    public static final String SUBJECT_MERCHANT = "MERCHANT";
    public static final String SUBJECT_PERSON = "PERSON";

    /** 评价内容 / 证据清单上限（openapi {@code TradeReviewRequest} 与库列宽）。 */
    static final int MAX_COMMENT_LENGTH = 1000;

    /** 号段业务标签（与其它号源调用同口径，便于排障）。 */
    static final String BIZ_TAG_REVIEW = "review";

    private static final Logger log = LoggerFactory.getLogger(ReviewCommandService.class);

    /** 只做 JSON 列序列化（{@code evidence_keys}），不注册任何模块；口径与 cred 的 XxxJson 一致。 */
    private static final ObjectMapper JSON = new ObjectMapper();

    private final OrderDao orderDao;
    private final OrderMonthLocator monthLocator;
    private final TradeReviewDao tradeReviewDao;
    private final CredScorePort credScorePort;
    private final IdGenerator idGenerator;
    private final OrderWriteIdempotency writeIdempotency;

    /**
     * @param orderDao       订单月表（按订单号定位，取 {@code buyer_id}/{@code seller_id}/{@code item_id}）
     * @param monthLocator   现有月表目录（逐月点查）
     * @param tradeReviewDao 互评表（不分片；唯一键冲突翻 3007）
     * @param credScorePort  CRED 评分事件（best-effort，永不阻断）
     * @param idGenerator    互评号雪花 | 号段号源
     * @param writeIdempotency 互评写操作的幂等闸门（任务 4.1；作用域 orderId + review）
     */
    public ReviewCommandService(OrderDao orderDao,
                                OrderMonthLocator monthLocator,
                                TradeReviewDao tradeReviewDao,
                                CredScorePort credScorePort,
                                IdGenerator idGenerator,
                                OrderWriteIdempotency writeIdempotency) {
        this.orderDao = Objects.requireNonNull(orderDao, "orderDao");
        this.monthLocator = Objects.requireNonNull(monthLocator, "monthLocator");
        this.tradeReviewDao = Objects.requireNonNull(tradeReviewDao, "tradeReviewDao");
        this.credScorePort = Objects.requireNonNull(credScorePort, "credScorePort");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
        this.writeIdempotency = Objects.requireNonNull(writeIdempotency, "writeIdempotency");
    }

    /**
     * 提交一条交易互评（不带幂等键的兼容入口；仅供内部调用与既有单测）。
     *
     * <p>HTTP 入口必须走 {@link #review(String, OrderActor, TradeReviewBody, String)}——
     * 契约要求 {@code Idempotency-Key} 必填。</p>
     *
     * @param apiOrderId 订单号（{@code O-<雪花 id>}）
     * @param actor      调用者（必须是该订单的买家或卖家本人）
     * @param body       评分 / 评价内容 / 证据（{@code rating} 必填 1~5）
     * @return 互评结果（{@code reviewId = trev_ + review_id}）
     */
    public String review(String apiOrderId, OrderActor actor, TradeReviewBody body) {
        long orderId = OrderNumbers.parse(apiOrderId);
        return doReview(apiOrderId, orderId, actor, body);
    }

    /**
     * 提交一条交易互评（带 {@code Idempotency-Key}，契约入口；任务 4.1 / 4.2 / design D6）。
     *
     * <p>幂等作用域 {@code orderId + review}：同键重放直接返回首次 {@code reviewId}，
     * <b>不写第二条评价、不重复上报 CRED</b>。若 Redis 不可用（fail-open），重放会走到业务层，
     * 由 {@code uk_order_reviewer} 兜底为 {@code 3007}——仍然只有一条评价行（无二次副作用）。</p>
     *
     * @param apiOrderId     订单号
     * @param actor          调用者（必须是该订单的买家或卖家本人）
     * @param body           评分 / 评价内容 / 证据
     * @param idempotencyKey 客户端 {@code Idempotency-Key}（缺失 → {@code 400 + 1001}）
     * @return 首次结果或重放的首次结果（{@code reviewId}）
     */
    public String review(String apiOrderId, OrderActor actor, TradeReviewBody body, String idempotencyKey) {
        long orderId = OrderNumbers.parse(apiOrderId);
        return writeIdempotency.execute(OrderWriteIdempotency.OPERATION_REVIEW, orderId, idempotencyKey,
                () -> doReview(apiOrderId, orderId, actor, body));
    }

    /** 互评的实际业务动作（身份 / 状态 / 唯一键 / CRED 上报）。 */
    private String doReview(String apiOrderId, long orderId, OrderActor actor, TradeReviewBody body) {
        OrderEntity order = OrderLocator.locate(orderDao, monthLocator, orderId);
        int rating = requireRating(body);

        boolean buyer = actor != null && actor.userId() == order.getBuyerId();
        boolean seller = actor != null && actor.userId() == order.getSellerId();
        if (!buyer && !seller) {
            throw new TradeBusinessException(ErrorCode.FORBIDDEN,
                    "仅交易双方本人可互评：orderId=" + apiOrderId);
        }
        if (!STATUS_COMPLETED.equals(order.getStatus())) {
            throw statusNotAllowed("互评", orderId, order.getStatus());
        }

        long reviewerId = actor.userId();
        long revieweeId = buyer ? order.getSellerId() : order.getBuyerId();
        LocalDateTime now = utcNow();
        long reviewId = idGenerator.nextId(BIZ_TAG_REVIEW);

        TradeReviewEntity review = new TradeReviewEntity();
        review.setReviewId(reviewId);
        review.setOrderId(orderId);
        review.setItemId(order.getItemId());
        review.setReviewerId(reviewerId);
        review.setRevieweeId(revieweeId);
        review.setRating(rating);
        review.setComment(normalizeComment(body));
        review.setEvidenceKeys(toEvidenceJson(body));
        review.setCreatedAt(now);

        try {
            tradeReviewDao.insert(review);
        } catch (RuntimeException e) {
            if (isDuplicateReview(e)) {
                // uk_order_reviewer(order_id, reviewer_id) 是「每单每方至多一条」的最终事实
                throw statusNotAllowed("重复互评", orderId, order.getStatus());
            }
            throw e;
        }

        String apiReviewId = REVIEW_ID_PREFIX + reviewId;
        publishReviewScore(apiReviewId, revieweeId, revieweeIsSeller(order, revieweeId), rating);
        log.info("交易互评成功 orderId={} reviewId={} reviewerId={} revieweeId={} rating={}",
                apiOrderId, apiReviewId, reviewerId, revieweeId, rating);
        return apiReviewId;
    }

    /**
     * 评分校验（Ruling 1：越界 → {@code 400 + 1002}）。
     *
     * <p>HTTP 入参已由 Bean Validation 拦过一次；本方法是为「应用层被直接调用 / 校验注解被绕过」
     * 兜底，保证错误码只有一份口径（不静默夹紧到 1 或 5）。</p>
     */
    static int requireRating(TradeReviewBody body) {
        Integer rating = body == null ? null : body.rating();
        if (rating == null) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT, "缺少 rating（1~5 星）");
        }
        if (rating < 1 || rating > 5) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    "rating 越界：" + rating + "（允许 1~5）");
        }
        return rating;
    }

    /**
     * 评分 → CRED {@code points}（{@code P-38} 定档前的唯一口径）。
     *
     * <p>{@code rating >= 4 → +5}、{@code == 3 → 0}、{@code <= 2 → -5}。定档后只改这一处映射，
     * 不改契约、不改其它调用方。</p>
     *
     * @param rating 1~5
     * @return 分值变动（整数分，带符号）
     */
    static BigDecimal pointsOf(int rating) {
        if (rating >= 4) {
            return new BigDecimal("5");
        }
        if (rating == 3) {
            return BigDecimal.ZERO;
        }
        return new BigDecimal("-5");
    }

    /**
     * CRED 上报（Ruling 2 / design D11 的 best-effort）：互评行已提交，失败只记 WARN。
     *
     * <p>端口实现本身承诺不抛，这里仍做一层兜底：任何异常都不得把已提交的互评变成 {@code 5xx}。</p>
     */
    private void publishReviewScore(String apiReviewId, long revieweeId, boolean revieweeIsSeller, int rating) {
        String subjectType = revieweeIsSeller ? SUBJECT_MERCHANT : SUBJECT_PERSON;
        try {
            credScorePort.publishReviewScore(new ReviewScoreCommand(
                    Long.toString(revieweeId), subjectType, pointsOf(rating), apiReviewId));
        } catch (RuntimeException e) {
            log.warn("CRED 评分事件上报失败（已降级，不回滚互评）bizId={} subjectId={} subjectType={} cause={}",
                    apiReviewId, revieweeId, subjectType, e.toString());
        }
    }

    private static boolean revieweeIsSeller(OrderEntity order, long revieweeId) {
        return revieweeId == order.getSellerId();
    }

    /** 评价内容：空白 → {@code null}；超 1000 字符 → {@code 400 + 1002}（不静默截断）。 */
    static String normalizeComment(TradeReviewBody body) {
        String comment = body == null ? null : body.comment();
        if (comment == null || comment.isBlank()) {
            return null;
        }
        String trimmed = comment.trim();
        if (trimmed.length() > MAX_COMMENT_LENGTH) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT,
                    "comment 超长：" + trimmed.length() + "（≤" + MAX_COMMENT_LENGTH + "）");
        }
        return trimmed;
    }

    /** 证据对象键列表 → JSON 列字符串（空列表 → {@code null}，与「无可选证据」同义）。 */
    static String toEvidenceJson(TradeReviewBody body) {
        List<String> keys = body == null ? null : body.evidenceKeys();
        if (keys == null || keys.isEmpty()) {
            return null;
        }
        try {
            return JSON.writeValueAsString(keys);
        } catch (JsonProcessingException e) {
            throw new TradeBusinessException(ErrorCode.PARAM_FORMAT, "evidenceKeys 无法序列化：" + e.getOriginalMessage());
        }
    }

    /**
     * 重复互评判定：cause 链里的 {@link SQLIntegrityConstraintViolationException} 且约束名是
     * {@code uk_order_reviewer}。
     *
     * <p>只认这一个唯一键：主键冲突（雪花撞车）是程序缺陷，必须按 500 暴露，不能伪装成
     * 「重复互评」让用户以为请求被正常挡下。</p>
     */
    static boolean isDuplicateReview(Throwable error) {
        Throwable current = error;
        int depth = 0;
        while (current != null && depth < 8) {
            if (current instanceof SQLIntegrityConstraintViolationException violation) {
                String message = violation.getMessage();
                return message != null && message.contains("uk_order_reviewer");
            }
            current = current.getCause();
            depth++;
        }
        return false;
    }

    private static TradeBusinessException statusNotAllowed(String action, long orderId, String currentStatus) {
        return new TradeBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                action + " 不允许：orderId=" + OrderNumbers.toApi(orderId) + " 当前状态=" + currentStatus);
    }

    /** UTC 墙钟、毫秒精度（与 {@code DATETIME(3)} 对齐）。 */
    private static LocalDateTime utcNow() {
        return LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.MILLIS);
    }
}
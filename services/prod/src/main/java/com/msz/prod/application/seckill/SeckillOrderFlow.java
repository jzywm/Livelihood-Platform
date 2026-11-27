package com.msz.prod.application.seckill;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.SeckillOrderOutcome;
import com.msz.prod.pojo.dto.SeckillOrderBody;
import com.msz.prod.pojo.entity.SeckillActivityEntity;
import com.msz.prod.pojo.entity.SeckillSkuEntity;
import com.msz.prod.repository.SeckillActivityMapper;
import com.msz.prod.repository.SeckillSkuMapper;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 秒杀下单用例（任务 11.3 / 11.4 / 11.5：{@code POST /prod/seckill/activities/{actId}/order}）。
 *
 * <p><b>执行顺序</b>（design D22 两套账：热点在 Redis、库层只做最终对账）：</p>
 * <ol>
 *   <li><b>参数</b>：{@code quantity} 缺失/非正整数 → {@code 1002}；{@code actId} 为空 → {@code 3006}；</li>
 *   <li><b>活动</b>：按主键点查，不存在 → {@code 404 + 3006}；派生状态非 {@code ONGOING}
 *       （预告 / 已结束）→ {@code 3007}；</li>
 *   <li><b>活动账本</b>：读 {@code seckill_sku} 行，余量不足 → {@code 3007}（只扣活动账本，不动商品库存）；</li>
 *   <li><b>Redis 闸门</b>：预热 {@code prod:seckill:stock:*} + 单次 Lua 完成一人一单 / 限购 / 扣减，
 *       Redis 不可用 → {@code 504 + 5002}（<b>不降级为无限购</b>）；</li>
 *   <li><b>DB 对账</b>：{@code sold} 按 {@code version} 乐观锁推进（{@code WHERE version = ? AND
 *       sold + qty <= stock}），冲突有限次重读重算（{@link #MAX_DEDUCT_ATTEMPTS}），仍失败则回补 Redis
 *       （{@code INCR} 库存 + {@code DEL} 一人一单键）并返回 {@code 3007}；</li>
 *   <li><b>凭证</b>：{@code seckillVoucher = skv_ + 全局号}，Hash 落
 *       {@code prod:seckill:voucher:{voucher}}（{@code actId}/{@code itemId}/{@code quantity}/
 *       {@code issued_at}，TTL 15 分钟）；{@code orderId} 恒 {@code null}（本接口不代建 TRADE 订单）。</li>
 * </ol>
 *
 * <p><b>只有一件真实扣减面</b>：活动账本在 {@code seckill_sku}，商品库存 {@code item} 的任何字段都不改
 * （D22：售罄不清空商品库存、不影响商品页可见性与正常售价售卖）。</p>
 *
 * <p><b>多规格取舍</b>：契约 {@code SeckillOrderRequest} 只有 {@code quantity}、没有规格字段，
 * 因此下单落在该活动「{@code spec} 升序第一行」——单规格活动（{@code uk_activity_spec} 一活动一行）
 * 完全一致；多规格活动的规格选择需契约补字段，属本变更的已知缺口（已在交付说明中登记）。</p>
 */
@Service
public class SeckillOrderFlow {

    private static final Logger log = LoggerFactory.getLogger(SeckillOrderFlow.class);

    /** DB 对账的乐观锁重试上限（有限次重读重算，热点压力不该在库层排队）。 */
    public static final int MAX_DEDUCT_ATTEMPTS = 3;

    /** 扣减成功的结果状态（契约 {@code SeckillDeductStatus} 唯一值）。 */
    public static final String DEDUCTED = "DEDUCTED";

    private final SqlSessionFactory sessionFactory;

    private final SeckillStockGate stockGate;

    private final SeckillVoucherStore voucherStore;

    private final SeckillClock clock;

    private final IdGenerator idGenerator;

    /**
     * @param sessionFactory 6 表共享的 MyBatis 工厂
     * @param stockGate      Redis 闸门（预热 + 一人一单 + 热点扣减）
     * @param voucherStore   凭证签发（Redis Hash，TTL 15 分钟）
     * @param clock          活动状态派生与 {@code issued_at} 用的当前时刻
     * @param idGenerator    公共发号端口（凭证号 {@code skv_} + 全局号）
     */
    public SeckillOrderFlow(SqlSessionFactory sessionFactory,
                            SeckillStockGate stockGate,
                            SeckillVoucherStore voucherStore,
                            SeckillClock clock,
                            IdGenerator idGenerator) {
        this.sessionFactory = sessionFactory;
        this.stockGate = stockGate;
        this.voucherStore = voucherStore;
        this.clock = clock;
        this.idGenerator = idGenerator;
    }

    /**
     * 秒杀扣减活动库存并签发凭证。
     *
     * @param accountId ACC 账户号（一人一单维度）
     * @param rawActId  活动编号
     * @param body      请求体（{@code quantity} 必填、≥1）
     * @return 凭证 + DB 对账后的余量（{@code orderId=null}、{@code deductStatus=DEDUCTED}）
     * @throws ProdBusinessException {@code 1002} 参数非法 / {@code 3006} 活动不存在 /
     *                               {@code 3007} 非进行中、售罄、超限购、已下单 / {@code 5002} Redis 不可用
     */
    public SeckillOrderOutcome order(long accountId, String rawActId, SeckillOrderBody body) {
        int quantity = requireQuantity(body);
        String actId = requireActId(rawActId);
        Instant now = clock.now();

        SeckillActivityEntity activity = loadActivity(actId);
        String derivedStatus = SeckillStatusDeriver.derive(activity.getStartAt(), activity.getEndAt(), now);
        if (!SeckillStatusDeriver.orderable(derivedStatus)) {
            throw statusNotAllowed("活动非进行中（status=" + derivedStatus + "），不可下单 actId=" + actId);
        }

        SeckillSkuEntity target = targetSku(actId);
        if (target == null || remainingOf(target) < quantity) {
            throw statusNotAllowed("活动库存不足（售罄）actId=" + actId + " quantity=" + quantity);
        }

        // 开抢前预热（SET NX）：多规格逐行预热；已存在的键不覆盖，避免把已被扣减的余量写回旧值
        long ttlSeconds = SeckillStatusDeriver.secondsUntil(activity.getEndAt(), now);
        for (SeckillSkuEntity sku : loadSkus(actId)) {
            stockGate.warmUp(actId, sku.getSpec(), remainingOf(sku), ttlSeconds);
        }

        SeckillStockGate.Result gate = stockGate.acquire(actId, target.getSpec(), accountId,
                quantity, activity.getPurchaseLimit(), ttlSeconds);
        switch (gate.outcome()) {
            case PASSED -> {
                // 继续 DB 对账
            }
            case INVALID_QUANTITY -> throw paramFormat("quantity 必须 ≥ 1：actId=" + actId);
            case ALREADY_ORDERED -> throw statusNotAllowed(
                    "该账号在本活动已下单（一人一单）actId=" + actId + " accountId=" + accountId);
            case LIMIT_EXCEEDED -> throw statusNotAllowed(
                    "超过活动限购 purchaseLimit=" + activity.getPurchaseLimit() + " actId=" + actId);
            case SOLD_OUT -> throw statusNotAllowed("活动库存不足（售罄）actId=" + actId);
            default -> throw statusNotAllowed("闸门拒绝 actId=" + actId + " outcome=" + gate.outcome());
        }

        long remainingStock = deduct(actId, target, quantity, accountId, now);
        String voucher = SeckillRedisKeys.VOUCHER_ID_PREFIX
                + idGenerator.nextId(SeckillRedisKeys.VOUCHER_BIZ_TAG);
        voucherStore.issue(voucher, actId, activity.getItemId(), quantity, now);
        log.info("秒杀下单成功 actId={} accountId={} quantity={} remainingStock={} voucher={}",
                actId, accountId, quantity, remainingStock, voucher);
        return new SeckillOrderOutcome(actId, activity.getItemId(), voucher, null, remainingStock, DEDUCTED);
    }

    /**
     * DB 最终对账：{@code sold} 按 {@code version} 乐观锁推进。
     *
     * <p>每次尝试都重读行（{@code LocalCacheScope.STATEMENT}，不吃会话缓存），
     * 冲突就重算；重试耗尽或 DB 库存不足时回补 Redis 并返回 {@code 3007}。</p>
     */
    private long deduct(String actId, SeckillSkuEntity target, int quantity, long accountId, Instant now) {
        String spec = target.getSpec();
        try (SqlSession session = sessionFactory.openSession()) {
            SeckillSkuMapper mapper = session.getMapper(SeckillSkuMapper.class);
            for (int attempt = 1; attempt <= MAX_DEDUCT_ATTEMPTS; attempt++) {
                SeckillSkuEntity current = mapper.selectById(target.getSeckillSkuId());
                if (current == null || remainingOf(current) < quantity) {
                    rollingBack(actId, spec, accountId, quantity, "DB 库存不足");
                    throw statusNotAllowed("活动库存不足（DB 对账拒绝）actId=" + actId);
                }
                int updated = mapper.deduct(current.getSeckillSkuId(), quantity, current.getVersion(), now);
                if (updated == 1) {
                    long remaining = mapper.sumRemaining(actId);
                    session.commit();
                    return Math.max(remaining, 0L);
                }
                log.warn("秒杀 sold 乐观锁冲突，重读重算 actId={} skuId={} attempt={}/{}",
                        actId, current.getSeckillSkuId(), attempt, MAX_DEDUCT_ATTEMPTS);
            }
        }
        rollingBack(actId, spec, accountId, quantity, "乐观锁重试耗尽");
        throw statusNotAllowed("活动库存对账冲突，请重试 actId=" + actId);
    }

    /** 回补热点账：{@code INCR} 库存 + {@code DEL} 一人一单键（回补失败只记 ERROR）。 */
    private void rollingBack(String actId, String spec, long accountId, int quantity, String reason) {
        log.warn("秒杀扣减失败回补 Redis actId={} accountId={} quantity={} reason={}",
                actId, accountId, quantity, reason);
        stockGate.release(actId, spec, accountId, quantity);
    }

    private SeckillActivityEntity loadActivity(String actId) {
        try (SqlSession session = sessionFactory.openSession()) {
            SeckillActivityEntity activity = session.getMapper(SeckillActivityMapper.class).selectById(actId);
            if (activity == null) {
                throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND, "秒杀活动不存在：" + actId);
            }
            return activity;
        }
    }

    private List<SeckillSkuEntity> loadSkus(String actId) {
        try (SqlSession session = sessionFactory.openSession()) {
            return session.getMapper(SeckillSkuMapper.class).selectByActivity(actId);
        }
    }

    /** 下单目标行：契约无规格字段，取 {@code spec} 升序第一行（单规格活动即唯一行）。 */
    private SeckillSkuEntity targetSku(String actId) {
        List<SeckillSkuEntity> skus = loadSkus(actId);
        return skus.isEmpty() ? null : skus.get(0);
    }

    private static long remainingOf(SeckillSkuEntity sku) {
        return (long) sku.getStock() - sku.getSold();
    }

    /** {@code quantity}：缺失、非整数或 {@code < 1} → {@code 1002}（契约 {@code minimum: 1}）。 */
    static int requireQuantity(SeckillOrderBody body) {
        if (body == null || body.quantity() == null) {
            throw paramFormat("缺少必填字段 quantity");
        }
        int quantity = body.quantity();
        if (quantity < 1) {
            throw paramFormat("quantity 必须 ≥ 1，实际=" + quantity);
        }
        return quantity;
    }

    private static String requireActId(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND, "actId 为空");
        }
        return value;
    }

    private static ProdBusinessException paramFormat(String message) {
        return new ProdBusinessException(ErrorCode.PARAM_FORMAT, message);
    }

    private static ProdBusinessException statusNotAllowed(String message) {
        return new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED, message);
    }
}
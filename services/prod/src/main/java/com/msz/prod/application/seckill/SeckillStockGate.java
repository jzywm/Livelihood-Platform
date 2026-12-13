package com.msz.prod.application.seckill;

import com.msz.common.api.ErrorCode;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.domain.support.ProdBusinessException;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * 秒杀 Redis 闸门（任务 11.3，design D22 两套账的热点半边）。
 *
 * <p><b>预热</b>：开抢前把 {@code seckill_sku.stock - sold} 写入
 * {@code prod:seckill:stock:{actId}:{spec}}，TTL = 距 {@code end_at} 剩余秒；
 * 用 {@code SET NX} 写入，已有键不覆盖（多实例同时预热只有一份生效，且不会把已被扣减的余量写回旧值）。</p>
 *
 * <p><b>闸门（单次 Lua，{@code StringRedisOps.evalInteger}）</b>一次完成三件事：</p>
 * <ol>
 *   <li>{@code quantity ≥ 1} 与限购校验（{@code quantity ≤ purchaseLimit}）——不通过直接返回，
 *       不占用一人一单键；</li>
 *   <li>{@code SETNX prod:seckill:user:{actId}:{accountId}}（值 = 本次件数，TTL = 距 {@code end_at} 剩余秒）：
 *       已存在即「一人一单」冲突；</li>
 *   <li>{@code DECRBY} 库存键，结果 {@code < 0} 则 {@code INCRBY} 回补并 {@code DEL} 一人一单键
 *       （售罄不吞掉用户的购买资格）。</li>
 * </ol>
 *
 * <p><b>整数解码（P-62）</b>：闸门脚本 {@code return left} / {@code return -N} 都是整数回复，
 * 必须走 {@link StringRedisOps#evalInteger}（Lettuce {@code ScriptOutputType.INTEGER}）；此前误用
 * {@code eval} 的 {@code VALUE} 解码，真实 Redis 抛
 * {@code ValueOutput does not support set(long)}，扣减恒 {@code 5002}。修复只改解码类型，
 * <b>不把 5002 改判成成功、不吞异常</b>：Redis 不可用仍拒绝服务。</p>
 *
 * <p><b>不降级为无限购</b>：Redis 不可用时本类把异常翻成 {@code 5002}（HTTP {@code 504}）拒绝服务，
 * <b>不会</b>「放行到 DB 再兜底」——那会在热点路径上把并发压回数据库并失去一人一单。</p>
 *
 * <p>本类不读库：库存事实来源是 DB 的 {@code seckill_sku}，本类只承载热点余量。</p>
 */
@Service
public class SeckillStockGate {

    private static final Logger log = LoggerFactory.getLogger(SeckillStockGate.class);

    /**
     * 闸门脚本（单次 eval 原子完成限购、一人一单与库存扣减）。
     *
     * <p>{@code KEYS = [一人一单键, 库存键]}；{@code ARGV = [quantity, purchaseLimit, ttlSeconds]}。
     * 返回：{@code ≥0} 扣减后余量（成功）；{@code -1} 已下单；{@code -2} 超限购；
     * {@code -3} 售罄（已回补）；{@code -4} 件数非法。</p>
     */
    public static final String GATE_SCRIPT = """
            -- seckill:gate
            local quantity = tonumber(ARGV[1])
            local limit = tonumber(ARGV[2])
            local ttl = tonumber(ARGV[3])
            if quantity == nil or quantity < 1 then
              return -4
            end
            if limit ~= nil and limit >= 1 and quantity > limit then
              return -2
            end
            if redis.call('setnx', KEYS[1], ARGV[1]) == 0 then
              return -1
            end
            redis.call('expire', KEYS[1], ttl)
            local left = redis.call('decrby', KEYS[2], ARGV[1])
            if left < 0 then
              redis.call('incrby', KEYS[2], ARGV[1])
              redis.call('del', KEYS[1])
              return -3
            end
            return left
            """;

    /**
     * 回补脚本：{@code INCRBY} 库存 + {@code DEL} 一人一单键（DB 对账失败时把热点账退回原状，
     * 允许用户重试）。{@code KEYS = [库存键, 一人一单键]}；{@code ARGV = [quantity]}。
     */
    public static final String COMPENSATE_SCRIPT = """
            -- seckill:compensate
            redis.call('incrby', KEYS[1], ARGV[1])
            redis.call('del', KEYS[2])
            return 1
            """;

    /** 闸门判定结果。 */
    public enum Outcome {
        /** 通过：库存已在 Redis 原子扣减，可进入 DB 对账。 */
        PASSED,
        /** 该账号在本活动已下单（一人一单）。 */
        ALREADY_ORDERED,
        /** 件数超过活动限购。 */
        LIMIT_EXCEEDED,
        /** 活动库存不足（Redis 余量已回补）。 */
        SOLD_OUT,
        /** 件数非法（{@code < 1}）。 */
        INVALID_QUANTITY
    }

    /**
     * 闸门返回。
     *
     * @param outcome   判定
     * @param remaining 通过时 Redis 侧的扣减后余量；未通过为 {@code -1}
     */
    public record Result(Outcome outcome, long remaining) {

        /** 是否通过。 */
        public boolean passed() {
            return outcome == Outcome.PASSED;
        }
    }

    private final StringRedisOps redisOps;

    /**
     * @param redisOps 六个原语的 Redis 抽象（{@code config/ProdConfiguration} 装配，懒加载）
     */
    public SeckillStockGate(@Lazy StringRedisOps redisOps) {
        this.redisOps = redisOps;
    }

    /**
     * 预热门店的单个规格库存键（{@code SET NX}，已存在不覆盖）。
     *
     * @param actId        活动编号
     * @param spec         规格（无规格传空串）
     * @param remaining    预热余量（{@code stock - sold}，负值按 0 预热）
     * @param ttlSeconds   距活动结束剩余秒（≥1）
     * @return {@code true} 表示本次写入生效；{@code false} 表示键已存在
     */
    public boolean warmUp(String actId, String spec, long remaining, long ttlSeconds) {
        String key = SeckillRedisKeys.stockKey(actId, spec);
        long value = Math.max(remaining, 0L);
        try {
            return Boolean.TRUE.equals(redisOps.setNx(key, Long.toString(value), Math.max(ttlSeconds, 1L)));
        } catch (RuntimeException e) {
            throw unavailable("预热秒杀库存失败 key=" + key, e);
        }
    }

    /**
     * 原子闸门：限购 + 一人一单 + 库存扣减。
     *
     * @param actId        活动编号
     * @param spec         规格（无规格传空串）
     * @param accountId    ACC 账户号
     * @param quantity     购买件数
     * @param purchaseLimit 活动每人限购件数（≥1）
     * @param ttlSeconds   一人一单键 TTL（距活动结束剩余秒，≥1）
     * @return 判定 + 余量（未通过时余量为 {@code -1}）
     * @throws ProdBusinessException Redis 不可用（{@code 5002}，不降级为无限购）
     */
    public Result acquire(String actId, String spec, long accountId, int quantity,
                          int purchaseLimit, long ttlSeconds) {
        String userKey = SeckillRedisKeys.userKey(actId, accountId);
        String stockKey = SeckillRedisKeys.stockKey(actId, spec);
        Object raw;
        try {
            raw = redisOps.evalInteger(GATE_SCRIPT, List.of(userKey, stockKey),
                    List.of(Integer.toString(quantity), Integer.toString(purchaseLimit),
                            Long.toString(Math.max(ttlSeconds, 1L))));
        } catch (RuntimeException e) {
            throw unavailable("秒杀闸门不可用（一人一单/库存校验失败）actId=" + actId
                    + " accountId=" + accountId, e);
        }
        long code = asLong(raw, "闸门脚本", actId);
        if (code >= 0) {
            return new Result(Outcome.PASSED, code);
        }
        Outcome outcome = switch ((int) code) {
            case -1 -> Outcome.ALREADY_ORDERED;
            case -2 -> Outcome.LIMIT_EXCEEDED;
            case -3 -> Outcome.SOLD_OUT;
            default -> Outcome.INVALID_QUANTITY;
        };
        log.warn("秒杀闸门拦截 actId={} accountId={} quantity={} code={} outcome={}",
                actId, accountId, quantity, code, outcome);
        return new Result(outcome, -1L);
    }

    /**
     * 回补：{@code INCRBY} 库存键 + {@code DEL} 一人一单键（DB 对账失败或 DB 库存不足时调用）。
     *
     * <p>回补本身失败只记 ERROR，不再上抛——此时闸门扣减已经发生，上抛只会把「订单失败」
     * 说成「依赖超时」，反倒误导前端重试。</p>
     *
     * @param actId     活动编号
     * @param spec      规格
     * @param accountId ACC 账户号
     * @param quantity  回补件数
     */
    public void release(String actId, String spec, long accountId, int quantity) {
        String stockKey = SeckillRedisKeys.stockKey(actId, spec);
        String userKey = SeckillRedisKeys.userKey(actId, accountId);
        try {
            redisOps.evalInteger(COMPENSATE_SCRIPT, List.of(stockKey, userKey),
                    List.of(Integer.toString(quantity)));
        } catch (RuntimeException e) {
            log.error("回补秒杀库存失败（Redis 恢复后需人工核对）actId={} spec={} accountId={} quantity={}",
                    actId, spec, accountId, quantity, e);
        }
    }

    /**
     * 读本账号已抢件数（活动详情 {@code myPurchasedQuantity}）。
     *
     * <p>详情是读路径：Redis 不可用时降级为 {@code 0} 并记 WARN，<b>不阻断</b>详情
     * （拒绝服务只针对下单闸门，见 {@link #acquire}）。</p>
     *
     * @param actId     活动编号
     * @param accountId ACC 账户号
     * @return 已抢件数（未参与为 0）
     */
    public int purchasedQuantity(String actId, long accountId) {
        String userKey = SeckillRedisKeys.userKey(actId, accountId);
        Object value;
        try {
            value = redisOps.get(userKey);
        } catch (RuntimeException e) {
            log.warn("读取秒杀一人一单记录失败，详情按 0 降级 key={}", userKey, e);
            return 0;
        }
        if (value == null) {
            return 0;
        }
        try {
            return Math.max(Integer.parseInt(String.valueOf(value).trim()), 0);
        } catch (NumberFormatException e) {
            log.warn("秒杀一人一单记录不是整数，详情按 0 降级 key={} value={}", userKey, value);
            return 0;
        }
    }

    private static long asLong(Object raw, String label, String actId) {
        if (raw instanceof Number number) {
            return number.longValue();
        }
        throw new ProdBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                label + "返回值不可识别 actId=" + actId + " value=" + raw);
    }

    private static ProdBusinessException unavailable(String message, RuntimeException cause) {
        log.error("{}：{}", message, cause == null ? "" : cause.getMessage(), cause);
        return new ProdBusinessException(ErrorCode.DEPENDENCY_TIMEOUT, message);
    }
}
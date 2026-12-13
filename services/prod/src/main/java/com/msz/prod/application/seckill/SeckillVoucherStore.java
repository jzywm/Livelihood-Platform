package com.msz.prod.application.seckill;

import com.msz.common.api.ErrorCode;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.domain.support.ProdBusinessException;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * 秒杀凭证的写入落点（任务 11.5，{@code er.md} §6.4「Redis 秒杀凭证」）。
 *
 * <p><b>键与字段</b>：{@code prod:seckill:voucher:{voucher}} 为 Hash，字段
 * {@code actId} / {@code itemId} / {@code quantity} / {@code issued_at}（ISO-8601），
 * TTL 15 分钟——TRADE 建单时按 C-16 三元校验（一次性 / 未过期 / 与 {@code itemId} 匹配）。</p>
 *
 * <p><b>一次性</b>：核销（读 + 删除）由 TRADE 侧完成，本服务只签发；凭证号 {@code skv_} + 全局号
 * 由用例经 {@code IdGenerator} 取得，本类不自己发号。</p>
 *
 * <p><b>写失败语义</b>：Redis 不可用 → {@code 5002}（HTTP {@code 504}）。凭证是下单成功的必要条件，
 * 不返回「无凭证的成功」。</p>
 */
@Service
public class SeckillVoucherStore {

    private static final Logger log = LoggerFactory.getLogger(SeckillVoucherStore.class);

    /**
     * 凭证写入脚本：{@code HSET} 四个字段 + {@code EXPIRE}，一次 eval 原子完成。
     *
     * <p>{@code KEYS = [凭证键]}；{@code ARGV = [actId, itemId, quantity, issued_at, ttlSeconds]}。
     * 脚本 {@code return 1} 是<b>整数回复</b>，必须走 {@code evalInteger}
     * （P-62：{@code eval} 的 {@code VALUE} 解码在真实 Redis 上会抛
     * {@code ValueOutput does not support set(long)}，导致签发失败折成 {@code 5002}）。</p>
     */
    public static final String ISSUE_SCRIPT = """
            -- seckill:voucher
            redis.call('hset', KEYS[1],
              'actId', ARGV[1],
              'itemId', ARGV[2],
              'quantity', ARGV[3],
              'issued_at', ARGV[4])
            redis.call('expire', KEYS[1], tonumber(ARGV[5]))
            return 1
            """;

    private final StringRedisOps redisOps;

    /**
     * @param redisOps 六个原语的 Redis 抽象（{@code config/ProdConfiguration} 装配，懒加载）
     */
    public SeckillVoucherStore(@Lazy StringRedisOps redisOps) {
        this.redisOps = redisOps;
    }

    /**
     * 签发凭证（Hash 落 Redis，TTL 15 分钟）。
     *
     * @param voucher  凭证号（{@code skv_} 前缀）
     * @param actId    活动编号
     * @param itemId   活动关联商品（{@code item_} 前缀，TRADE 三元校验用）
     * @param quantity 本次件数（≥1）
     * @param issuedAt 签发时刻
     * @throws com.msz.prod.domain.support.ProdBusinessException Redis 不可用（{@code 5002}）
     */
    public void issue(String voucher, String actId, String itemId, int quantity, Instant issuedAt) {
        String key = SeckillRedisKeys.voucherKey(voucher);
        try {
            redisOps.evalInteger(ISSUE_SCRIPT, List.of(key),
                    List.of(actId == null ? "" : actId,
                            itemId == null ? "" : itemId,
                            Integer.toString(quantity),
                            issuedAt == null ? "" : issuedAt.toString(),
                            Long.toString(SeckillRedisKeys.VOUCHER_TTL_SECONDS)));
        } catch (RuntimeException e) {
            log.error("写入秒杀凭证失败 voucher={}", voucher, e);
            throw new ProdBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "写入秒杀凭证失败 voucher=" + voucher + "：" + e.getMessage());
        }
    }
}
package com.msz.prod.application.seckill;

/**
 * 秒杀三类 Redis 键与凭证口径的唯一落点（{@code er.md} §6.4 / §3，design D22）。
 *
 * <table border="1">
 *   <caption>键空间（统一 {@code prod:} 前缀，多服务共用实例时不与其它域互相抢占）</caption>
 *   <tr><th>键</th><th>值</th><th>TTL</th></tr>
 *   <tr><td>{@code prod:seckill:stock:{actId}:{spec}}</td><td>余量整数（{@code stock - sold} 预热）</td>
 *       <td>距 {@code end_at} 剩余秒</td></tr>
 *   <tr><td>{@code prod:seckill:user:{actId}:{accountId}}</td><td>已抢件数（{@code SET NX} 占位）</td>
 *       <td>距 {@code end_at} 剩余秒</td></tr>
 *   <tr><td>{@code prod:seckill:voucher:{voucher}}</td>
 *       <td>Hash({@code actId}/{@code itemId}/{@code quantity}/{@code issued_at})</td>
 *       <td>15 分钟（一次性核销，TRADE 建单）</td></tr>
 * </table>
 *
 * <p><b>为什么不落用户购买记录表</b>：一人一单只占 Redis 键（{@code er.md} §6.6「不存用户标识」/ J-07），
 * 库内只有 {@code seckill_sku.sold} 这件数账本。</p>
 */
public final class SeckillRedisKeys {

    /** 活动库存预热键前缀（余量整数）。 */
    public static final String STOCK_PREFIX = "prod:seckill:stock:";

    /** 一人一单占位键前缀（值 = 已抢件数）。 */
    public static final String USER_PREFIX = "prod:seckill:user:";

    /** 秒杀凭证键前缀（Hash）。 */
    public static final String VOUCHER_PREFIX = "prod:seckill:voucher:";

    /** 凭证 TTL：15 分钟（任务 11.5）。 */
    public static final long VOUCHER_TTL_SECONDS = 900L;

    /** 凭证号前缀（契约 {@code seckillVoucher} 示例 {@code skv_8f7e6d5c4b3a}；与 {@code ProdIdGenerator.VOUCHER_PREFIX} 逐字一致）。 */
    public static final String VOUCHER_ID_PREFIX = "skv_";

    /**
     * 凭证号最大长度（字符）：口径取契约 C-16 的 {@code OrderCreateRequest.seckillVoucher}
     * {@code maxLength: 64}。核销入口按此上限做入参拒斥，超长直接按无效凭证 {@code 3007}
     * （不拼进 Redis 键、不产生任何读写）。
     */
    public static final int VOUCHER_MAX_LENGTH = 64;

    /** 凭证取号的 {@code bizTag}（与 {@code ProdIdGenerator.SECKILL_BIZ_TAG} 逐字一致）。 */
    public static final String VOUCHER_BIZ_TAG = "seckill";

    /** 凭证件数 Hash 字段（与 {@code er.md} §6.4 逐字一致）。 */
    public static final String FIELD_ACT_ID = "actId";

    /** 凭证商品字段。 */
    public static final String FIELD_ITEM_ID = "itemId";

    /** 凭证件数字段。 */
    public static final String FIELD_QUANTITY = "quantity";

    /** 凭证签发时间字段（ISO-8601）。 */
    public static final String FIELD_ISSUED_AT = "issued_at";

    private SeckillRedisKeys() {
    }

    /** 活动库存键：{@code prod:seckill:stock:{actId}:{spec}}（无规格时 {@code spec} 为空串，键以 {@code :} 结尾）。 */
    public static String stockKey(String actId, String spec) {
        return STOCK_PREFIX + actId + ":" + (spec == null ? "" : spec);
    }

    /** 一人一单键：{@code prod:seckill:user:{actId}:{accountId}}。 */
    public static String userKey(String actId, long accountId) {
        return USER_PREFIX + actId + ":" + accountId;
    }

    /** 凭证键：{@code prod:seckill:voucher:{voucher}}。 */
    public static String voucherKey(String voucher) {
        return VOUCHER_PREFIX + voucher;
    }
}
package com.msz.prod.application.seckill;

import com.msz.common.api.ErrorCode;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.SeckillVoucherConsumeOutcome;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;

/**
 * 秒杀凭证核销用例（本变更 8.1；设计 {@code design.md} D6「核销由 PROD 提供」）。
 *
 * <p><b>接口面</b>：服务内 {@code POST /prod/internal/seckill/vouchers/{voucher}/consume}，
 * 走在 {@code /prod/internal/**} 前缀下的内部 Token 守卫之后（{@code infrastructure/web/InternalTokenFilter}）。
 * 返回凭证 Hash 的三字段 {@code actId} / {@code itemId} / {@code quantity}；调用方（TRADE）据此
 * 完成契约 C-16 的「与 {@code itemId} 匹配」判定。</p>
 *
 * <p><b>一次性：单条 Lua 原子取并删</b>（{@link #CONSUME_SCRIPT} = {@code HMGET} + {@code DEL}，
 * 一次 {@code EVAL} 往返）。为什么不是 Redis {@code GETDEL}：凭证是 <b>Hash</b>
 * （{@code HSET} 四字段，见 {@code SeckillVoucherStore.ISSUE_SCRIPT}），而 Redis 的 {@code GETDEL}
 * 只对 <b>string</b> 键有效，对 Hash 键会直接报 {@code WRONGTYPE}；因此「GETDEL 语义」在这里
 * 必须由「同一脚本内取+删」实现——原子性与 GETDEL 等价，且<b>不是</b>「先 GET 再 DEL 两次调用」
 * （两次调用之间会给并发调用方留出双花窗口）。</p>
 *
 * <p><b>失败语义</b>（design D11：内部核销属写路径，错误码由 PROD 既有口径给出）：</p>
 * <ul>
 *   <li>凭证不存在 / 已核销 / 字段缺失或空白（{@code actId} / {@code itemId}）/ 件数非正整数 / 字段坏值
 *       → {@code 3007}（HTTP {@code 422}，{@code GlobalExceptionHandler} 既有映射，见其 {@code statusOf}）；</li>
 *   <li>Redis 不可用 → {@code 5002}（HTTP {@code 504}），与 {@code SeckillVoucherStore.issue}
 *       的写失败语义一致——<b>不降级为「核销成功」</b>，否则同一凭证可被二次消费。</li>
 * </ul>
 *
 * <p><b>不做的事</b>：不校验 {@code itemId} 是否等于下单商品（那是调用方的契约 C-16 三元校验）；
 * 不回补活动库存（{@code P-30} 待裁，禁止在这里擅自回补）；不写库（凭证只在 Redis）。</p>
 */
@Service
public class SeckillVoucherConsumeFlow {

    private static final Logger log = LoggerFactory.getLogger(SeckillVoucherConsumeFlow.class);

    /**
     * 核销脚本：{@code HMGET} 三字段 + {@code DEL}，同一脚本内原子完成（GETDEL 语义的 Hash 版）。
     *
     * <p>{@code KEYS = [凭证键]}；无 {@code ARGV}。返回<b>单个 bulk 字符串</b>
     * （{@code actId \u001f itemId \u001f quantity}，{@code string.char(31)} 分隔），
     * 而不是 Lua 数组——真实 Lettuce 的 {@code ScriptOutputType.VALUE} 对数组回复只会解出
     * 单值/不完整列表（P-62 联调实测：核销把三字段读成 1 个字段而误判 3007，且脚本已删键）。
     * bulk 回复在 {@code VALUE} 下确定可解，字段顺序也由本脚本固定，不依赖 Hash 遍历顺序。</p>
     *
     * <p>键不存在 → 空串且<b>不删键</b>；字段残缺 → 先删键再返回空串（坏凭证一次性销毁、不留可重试中间态）。</p>
     */
    public static final String CONSUME_SCRIPT = """
            -- seckill:consume
            local fields = redis.call('hmget', KEYS[1], 'actId', 'itemId', 'quantity')
            if fields[1] == false then
              return ''
            end
            redis.call('del', KEYS[1])
            if fields[2] == false or fields[3] == false then
              return ''
            end
            local sep = string.char(31)
            return fields[1] .. sep .. fields[2] .. sep .. fields[3]
            """;

    /** 核销失败统一业务码：凭证无效 / 已核销 / 字段坏（不新增码值）。 */
    private static final int INVALID_VOUCHER = ErrorCode.STATUS_NOT_ALLOWED;

    private final StringRedisOps redisOps;

    /**
     * @param redisOps 六个原语的 Redis 抽象（{@code config/ProdConfiguration} 装配，懒加载）
     */
    public SeckillVoucherConsumeFlow(@Lazy StringRedisOps redisOps) {
        this.redisOps = redisOps;
    }

    /**
     * 核销一张凭证（取并删，一次性）。
     *
     * @param voucher 凭证号（{@code skv_} 前缀；空白/超长按无效凭证处理，不查 Redis）
     * @return 凭证三字段（{@code actId} / {@code itemId} / {@code quantity}）
     * @throws ProdBusinessException 凭证无效或已核销（{@code 3007}）、Redis 不可用（{@code 5002}）
     */
    public SeckillVoucherConsumeOutcome consume(String voucher) {
        if (voucher == null || voucher.isBlank()) {
            throw invalid(voucher, "凭证号为空");
        }
        String trimmed = voucher.trim();
        if (trimmed.length() > SeckillRedisKeys.VOUCHER_MAX_LENGTH) {
            throw invalid(trimmed, "凭证号超长 " + trimmed.length());
        }
        String key = SeckillRedisKeys.voucherKey(trimmed);
        Object raw;
        try {
            raw = redisOps.eval(CONSUME_SCRIPT, List.of(key), List.of());
        } catch (RuntimeException e) {
            log.error("核销秒杀凭证失败 voucher={}", trimmed, e);
            throw new ProdBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "核销秒杀凭证失败 voucher=" + trimmed + "：" + e.getMessage());
        }
        List<String> fields = toStringList(raw);
        if (fields.size() < 3) {
            throw invalid(trimmed, "凭证不存在或已核销（脚本返回 " + fields.size() + " 个字段）");
        }
        if (isBlank(fields.get(0)) || isBlank(fields.get(1))) {
            throw invalid(trimmed, "凭证字段缺失或空白 actId=" + fields.get(0) + " itemId=" + fields.get(1));
        }
        int quantity;
        try {
            quantity = Integer.parseInt(fields.get(2) == null ? "" : fields.get(2).trim());
        } catch (NumberFormatException e) {
            throw invalid(trimmed, "凭证件数字段非法: " + fields.get(2));
        }
        if (quantity < 1) {
            throw invalid(trimmed, "凭证件数非正: " + quantity);
        }
        log.info("核销秒杀凭证成功 voucher={} actId={} itemId={} quantity={}",
                trimmed, fields.get(0), fields.get(1), quantity);
        return new SeckillVoucherConsumeOutcome(fields.get(0), fields.get(1), quantity);
    }

    /** 统一构造「凭证无效」：日志带原因、响应体只回 3007 的既有文案（不泄漏内部结构）。 */
    private static ProdBusinessException invalid(String voucher, String reason) {
        log.warn("拒绝核销秒杀凭证 voucher={}：{}", voucher, reason);
        return new ProdBusinessException(INVALID_VOUCHER, reason + " voucher=" + voucher);
    }

    /**
     * 字段是否空白：{@code null} 与只含空白都算「残缺」。
     *
     * <p>生产脚本 {@code HMGET} 对缺失字段回 {@code nil}（→ {@code null}），脏数据还可能是空串；
     * 两者都不能交给调用方——空白 {@code actId}/{@code itemId} 无法完成 C-16 的 {@code itemId} 匹配，
     * 按「字段残缺」与「已核销」同归 {@code 3007}（销毁该坏凭证，不留可重试的中间态）。</p>
     */
    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    /**
     * 把 {@code EVAL} 的返回值收成字符串列表：生产脚本返回<b>分隔符拼接的单个 bulk 字符串</b>
     * （{@link #CONSUME_SCRIPT}），内存替身/历史形态可能返回 {@code List<Object>}、数组或单值；
     * {@code null}（键不存在）收成空列表。
     */
    private static List<String> toStringList(Object raw) {
        if (raw == null) {
            return List.of();
        }
        if (raw instanceof String text) {
            if (text.isEmpty()) {
                return List.of();
            }
            return java.util.Arrays.asList(text.split("\u001f", -1));
        }
        if (raw instanceof List<?> list) {
            return list.stream().map(SeckillVoucherConsumeFlow::text).toList();
        }
        if (raw instanceof Object[] array) {
            return java.util.Arrays.stream(array).map(SeckillVoucherConsumeFlow::text).toList();
        }
        return List.of(text(raw));
    }

    /** {@code byte[]} 按 UTF-8 解码，其余 {@code toString}；{@code null} 原样保留（由调用方判缺失）。 */
    private static String text(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof byte[] bytes) {
            return new String(bytes, StandardCharsets.UTF_8);
        }
        return value.toString();
    }
}
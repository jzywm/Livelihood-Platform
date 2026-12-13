package com.msz.common.redis;

import java.util.List;

/**
 * 字符串 Redis 操作抽象（最小版），供 infra-idgen workerId 租约及后续 Lua（2.2）复用。
 *
 * <p>原语清单：{@code incr / expire / get / getDel / setNx / eval} 六个抽象方法，
 * 外加 {@link #set(String, String, long)}（覆盖写 + 秒级 TTL）——后者以 <b>default 方法</b>加入
 * （design D10），只有实现了 SET 的客户端覆盖，未覆盖的实现调用即抛。</p>
 *
 * <p><b>谁在用 {@code set}</b>：DELIVERY 的心跳刷新骑手实时位置（{@code rider:loc:{rider_id}}）
 * 用 {@code set}；其余实现若不覆盖，调用即抛 {@link UnsupportedOperationException}（不静默 no-op）。</p>
 */
public interface StringRedisOps {

    /** INCR：原子自增返回自增后的值。 */
    Long incr(String key);

    /** EXPIRE：设置 key 过期时间（秒），返回是否成功。 */
    Boolean expire(String key, long seconds);

    /** GET：返回 key 对应值，不存在返回 null。 */
    String get(String key);

    /** GETDEL：原子取出并删除 key（GETDEL 语义），返回旧值；不存在返回 null。 */
    String getDel(String key);

    /** SET NX + EX：仅当 key 不存在时写入并设置 TTL，返回是否写入成功。 */
    Boolean setNx(String key, String value, long ttlSeconds);

    /** EVAL：执行 Lua 脚本，keys/args 为脚本入参。 */
    Object eval(String script, List<String> keys, List<String> args);

    /**
     * 执行<b>整数回复</b>的 Lua 脚本（脚本以 {@code return <整数>} 结束），返回 Redis 的整数回复。
     *
     * <p><b>为什么要单列一个原语（P-62，真实缺陷记录）</b>：{@link #eval} 的 Lettuce 实现按
     * {@code ScriptOutputType.VALUE}（{@code ValueOutput}）解码；该输出类型只认识 bulk/status 回复，
     * 遇到整数回复会抛 {@code UnsupportedOperationException: io.lettuce.core.output.ValueOutput
     * does not support set(long)}。PROD 的秒杀闸门/凭证脚本与存证链尾脚本都是 {@code return 1}
     * （或扣减后余量）的整数回复，若走 {@link #eval} 会在真实 Redis 上失败并被折成 {@code 5002}。
     * 与 ACC 同类修复同口径（{@code AccLettuceStringRedisOps} 用 {@code ScriptOutputType.INTEGER}）。</p>
     *
     * <p><b>default 委托</b>：内存测试替身/历史实现只需保留现有 {@link #eval} 语义即可继续工作；
     * 真实 Lettuce 实现覆盖本方法为 {@code ScriptOutputType.INTEGER}。调用方据此显式声明
     * 「本脚本返回整数」，不再让解码类型由实现碰运气。</p>
     *
     * <p>MUST NOT 用于返回字符串/数组的脚本（那会得到整数解码错误）；返回数组的脚本继续用
     * {@link #eval}。</p>
     *
     * @param script Lua 脚本（整数回复）
     * @param keys   KEYS 入参
     * @param args   ARGV 入参
     * @return 整数回复（Lettuce 实现为 {@link Long}；default 委托的结果由实现决定）
     */
    default Object evalInteger(String script, List<String> keys, List<String> args) {
        return eval(script, keys, args);
    }

    /**
     * SET（覆盖写 + 秒级 TTL）：等价 {@code SET key value EX ttlSeconds}，已存在的键整串覆盖，
     * 不做 NX 判断（需要「仅当不存在才写」用 {@link #setNx(String, String, long)}）。
     *
     * <p><b>为何是 default 方法</b>：本原语按 design D10 后补到既有的六原语之后，而
     * ACC / CRED / PROD / TRADE / PROFILE 的服务代码与测试替身共有十几个 {@code implements
     * StringRedisOps} 实现类；若加成抽象方法，全仓 {@code mvn verify} 会因编译失败而红。
     * 加到接口上必须保证「只加方法、不改既有六个原语的签名」，default 方法把回归面收在
     * {@code services/_common} 本模块内。</p>
     *
     * <p><b>未覆盖即抛</b>：只有实现了 SET 的客户端覆盖本方法（目前为
     * {@code LettuceStringRedisOps}）；未覆盖的实现调用即抛 {@link UnsupportedOperationException}，
     * 不做静默 no-op。因此调用方不得假定任意 {@code StringRedisOps} 实例都支持覆盖写：
     * 需要该原语的业务应显式捕获该异常或只在已覆盖的实现上使用。</p>
     *
     * @param key       键
     * @param value     值（整串覆盖）
     * @param ttlSeconds 过期时间，单位<b>秒</b>（Redis {@code EX}，不做毫秒换算）
     * @throws UnsupportedOperationException 当前实现未覆盖 SET 时
     */
    default void set(String key, String value, long ttlSeconds) {
        throw new UnsupportedOperationException(
                "当前 StringRedisOps 实现未覆盖 SET（覆盖写 + 秒级 TTL）："
                        + getClass().getName()
                        + "；只有实现了 SET 的客户端覆盖，未覆盖的实现调用即抛");
    }
}

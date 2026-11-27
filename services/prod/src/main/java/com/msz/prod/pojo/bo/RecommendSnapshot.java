package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 一日推荐快照（design D8）：Redis 键 {@code prod:recommend:snapshot:{yyyyMMdd}} 的完整值。
 *
 * <p><b>版本号即「生成日」</b>：{@code version} 取 {@code Asia/Shanghai} 的 {@code yyyyMMdd}，
 * 可由时钟推出，因此不需要「当前版本指针」键；同一次请求只读一个 {@code version} 的整页数据，
 * 跨日绝不混批（spec「快照刷新与跨日隔离」）。</p>
 *
 * <p>{@code version} 同时写进 JSON：读取到的那份快照自带版本，测试与服务日志都能据此证明
 * 「这一页只来自一个版本」，而不是两次 {@code get} 拼出来的。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）；{@code items} 做不可变复制。</p>
 *
 * @param version 快照版本号（{@code yyyyMMdd}，{@code Asia/Shanghai} 生成日）
 * @param items   按非竞价、信用加权排序后的推荐行（整页同一版本）
 */
public record RecommendSnapshot(String version, List<RecommendItem> items) {

    /** 字段归一：{@code null} 版本视为空串、{@code null} 列表视为空列表，避免下游判空分支。 */
    public RecommendSnapshot {
        version = version == null ? "" : version.trim();
        items = items == null ? List.of() : List.copyOf(items);
    }
}
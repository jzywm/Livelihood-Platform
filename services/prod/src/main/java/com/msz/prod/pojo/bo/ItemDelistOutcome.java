package com.msz.prod.pojo.bo;

import java.time.Instant;

/**
 * 主动下架结果（用例输出，契约 {@code DelistResult} 的字段来源）。
 *
 * <p>{@code status} 恒为 {@code DELISTED}；{@code delistedAt} 为本动作写入的下架时间。
 * 下架是「置状态 + 留痕」，<b>不物理删除行</b>。</p>
 *
 * <p>本类只承载数据、不含业务方法（G-08）。</p>
 */
public record ItemDelistOutcome(String itemId, String status, Instant delistedAt) {
}
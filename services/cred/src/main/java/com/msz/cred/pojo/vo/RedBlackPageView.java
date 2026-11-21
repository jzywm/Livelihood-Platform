package com.msz.cred.pojo.vo;

import java.util.List;

/**
 * 红黑榜分页响应（契约 {@code RedBlackPage} = {@code PageResult} + {@code list}，openapi.yaml:1159）。
 *
 * <p><b>G-09 / design D10</b>：扁平携带 {@code list} / {@code total} / {@code page} / {@code pageSize}
 * 四个键，<b>不</b>用 {@code Envelope<PageResult<...>>} 形态。分页值取公共层归一后的结果
 * （{@code pageSize} 上限 100）。</p>
 *
 * @param list     当页榜单
 * @param total    总条数
 * @param page     页码
 * @param pageSize 每页条数
 */
public record RedBlackPageView(List<RedBlackItemView> list, long total, int page, int pageSize) {
}
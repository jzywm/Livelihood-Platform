package com.msz.cred.pojo.bo;

import java.util.List;

/**
 * 红黑榜分页结果（应用层结果）：扁平携带 {@code list} 与分页三元组（design D10）。
 *
 * <p>{@code page} / {@code pageSize} 是公共层归一后的值（{@code pageSize} 已夹紧到 100 以内），
 * 应用层<b>不</b>二次夹紧或改写。</p>
 *
 * @param list     当页榜单
 * @param total    满足筛选条件的总条数
 * @param page     归一后页码
 * @param pageSize 归一后每页条数
 */
public record RedBlackPageSummary(List<RedBlackSummary> list, long total, int page, int pageSize) {
}
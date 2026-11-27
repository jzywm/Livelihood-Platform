package com.msz.prod.pojo.bo;

import java.util.List;

/**
 * 秒杀会场分页结果（用例输出）：分页夹紧在用例内完成，控制器只按本结果重新组装
 * {@code PageResult<SeckillActivityView>}（G-09 要求内层类型以 {@code View} 结尾）。
 *
 * @param items    当前页活动（已按「进行中在前、同状态按开抢时间升序」排序）
 * @param total    满足筛选的活动总数
 * @param page     归一后的页码（≥1）
 * @param pageSize 归一后的每页条数（1~100）
 */
public record SeckillActivityPage(List<SeckillActivitySummary> items, long total, int page, int pageSize) {

    /** 当前页列表归一为不可变副本。 */
    public SeckillActivityPage {
        items = items == null ? List.of() : List.copyOf(items);
    }
}
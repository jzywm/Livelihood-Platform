package com.msz.prod.application.support;

import com.msz.common.api.ApiConventions;

/**
 * 分页夹紧的唯一落点：与 {@code com.msz.common.api.PageResult} 的构造语义逐条一致
 * （页码缺省 {@link ApiConventions#DEFAULT_PAGE}、每页缺省 {@link ApiConventions#DEFAULT_PAGE_SIZE}、
 * 上限 {@link ApiConventions#MAX_PAGE_SIZE}），但不在 {@code application/} 里构造
 * {@code PageResult<bo>}——G-09 要求模块内所有 {@code PageResult<T>} 的最内层类型以 {@code View} 结尾，
 * 用例输出是 bo，故只复用同源常量与同一夹紧规则，响应侧仍由控制器组装
 * {@code PageResult<*View>}。
 *
 * <p>本类无状态；{@link #offset(int, int)} 用 {@code long} 计算并夹到 {@link Integer#MAX_VALUE}，
 * 超深页不会整数溢出。</p>
 */
public final class PageWindows {

    private PageWindows() {
    }

    /** 页码归一：{@code null} 或小于 1 → 1。 */
    public static int page(Integer requestedPage) {
        if (requestedPage == null || requestedPage < ApiConventions.DEFAULT_PAGE) {
            return ApiConventions.DEFAULT_PAGE;
        }
        return requestedPage;
    }

    /** 每页条数归一：{@code null} 或小于 1 → 20；大于 100 → 100。 */
    public static int pageSize(Integer requestedPageSize) {
        if (requestedPageSize == null || requestedPageSize < 1) {
            return ApiConventions.DEFAULT_PAGE_SIZE;
        }
        return Math.min(requestedPageSize, ApiConventions.MAX_PAGE_SIZE);
    }

    /** 归一后的偏移量；超深页用 {@code long} 计算后饱和到 {@link Integer#MAX_VALUE}。 */
    public static int offset(int page, int pageSize) {
        long offset = (long) (page - 1) * pageSize;
        return offset > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) offset;
    }
}
package com.msz.common.api;

import java.util.List;

/**
 * 统一分页结果（放在 Envelope.data 内）。
 *
 * <p>分页超限口径（design D8）：{@code pageSize} 超过 {@link ApiConventions#MAX_PAGE_SIZE} 时夹紧到上限，
 * 不报错。口径收敛在类型构造处，避免各服务重复实现而走样。
 */
public record PageResult<T>(List<T> list, long total, int page, int pageSize) {

    /** 归一 page / pageSize：缺失回落默认值，超限夹紧到上限（与既有服务层口径逐字一致）。 */
    public PageResult {
        page = page < ApiConventions.DEFAULT_PAGE ? ApiConventions.DEFAULT_PAGE : page;
        pageSize = pageSize > ApiConventions.MAX_PAGE_SIZE ? ApiConventions.MAX_PAGE_SIZE
                : (pageSize < 1 ? ApiConventions.DEFAULT_PAGE_SIZE : pageSize);
    }
}

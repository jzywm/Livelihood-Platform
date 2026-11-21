package com.msz.common.api;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 3.5 分页超限口径：pageSize 超过上限 100 夹紧到 100，缺省回落 page=1 / pageSize=20。
 */
class PageResultPageSizeClampTest {

    @Test
    @DisplayName("3.5: pageSize=500 夹紧到上限 100，生效条数不超过 100")
    void ut_page_size_500_clamped_to_max() {
        int sourceRows = 500;
        PageResult<String> page = new PageResult<>(List.of(), sourceRows, 1, 500);

        assertThat(page.pageSize()).isEqualTo(ApiConventions.MAX_PAGE_SIZE);
        assertThat(page.pageSize()).isEqualTo(100);

        // 生效条数：源数据按夹紧后的 pageSize 截断，必不超过上限
        int effectiveRows = Math.min(sourceRows, page.pageSize());
        assertThat(effectiveRows).isLessThanOrEqualTo(ApiConventions.MAX_PAGE_SIZE);
    }

    @Test
    @DisplayName("3.5: 未传分页参数时回落默认 page=1 / pageSize=20")
    void ut_page_defaults_when_absent() {
        PageResult<String> page = new PageResult<>(List.of("a"), 1L, 0, 0);

        assertThat(page.page()).isEqualTo(ApiConventions.DEFAULT_PAGE);
        assertThat(page.page()).isEqualTo(1);
        assertThat(page.pageSize()).isEqualTo(ApiConventions.DEFAULT_PAGE_SIZE);
        assertThat(page.pageSize()).isEqualTo(20);
    }

    @Test
    @DisplayName("3.5: 区间内的 page / pageSize 与边界值 100 原样保留")
    void ut_page_within_range_untouched() {
        assertThat(new PageResult<>(List.of(), 0L, 3, 37).pageSize()).isEqualTo(37);
        assertThat(new PageResult<>(List.of(), 0L, 3, 37).page()).isEqualTo(3);
        assertThat(new PageResult<>(List.of(), 0L, 1, 100).pageSize()).isEqualTo(100);
    }
}

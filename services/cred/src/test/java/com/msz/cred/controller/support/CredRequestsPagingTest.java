package com.msz.cred.controller.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ApiConventions;
import com.msz.common.api.PageResult;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * {@link CredRequests#normalizePage} 分页归一（design D10 / spec「分页超限被夹紧」）：取值<b>只</b>来自
 * {@link PageResult} 构造器——{@code pageSize=500 → 100} 且不报错，非法值回落公共层默认，服务内无二次夹紧。
 */
class CredRequestsPagingTest {

    @Test
    void oversizedPageSizeIsClampedToHundredWithoutError() {
        CredRequests.Paging paging = CredRequests.normalizePage(1, 500);

        assertThat(paging.pageSize()).isEqualTo(100);
        assertThat(paging.pageSize()).isEqualTo(ApiConventions.MAX_PAGE_SIZE);
        assertThat(paging.page()).isEqualTo(1);
    }

    @Test
    void nonPositivePageSizeFallsBackToCommonDefault() {
        for (int raw : new int[] {0, -1, -100, Integer.MIN_VALUE}) {
            CredRequests.Paging paging = CredRequests.normalizePage(1, raw);

            assertThat(paging.pageSize())
                    .as("pageSize=%d 必须回落默认 %d", raw, ApiConventions.DEFAULT_PAGE_SIZE)
                    .isEqualTo(ApiConventions.DEFAULT_PAGE_SIZE);
        }
    }

    @Test
    void nonPositiveOrMissingPageFallsBackToCommonDefault() {
        for (Integer raw : new Integer[] {0, -1, -100, Integer.MIN_VALUE, null}) {
            CredRequests.Paging paging = CredRequests.normalizePage(raw, 20);

            assertThat(paging.page())
                    .as("page=%s 必须回落默认 %d", raw, ApiConventions.DEFAULT_PAGE)
                    .isEqualTo(ApiConventions.DEFAULT_PAGE);
        }
    }

    @Test
    void legalValuesPassThroughUnchanged() {
        assertThat(CredRequests.normalizePage(3, 37)).isEqualTo(new CredRequests.Paging(3, 37));
        assertThat(CredRequests.normalizePage(1, 100)).isEqualTo(new CredRequests.Paging(1, 100));
        assertThat(CredRequests.normalizePage(1, 1)).isEqualTo(new CredRequests.Paging(1, 1));
    }

    @Test
    void missingValuesUseConstructorDefaults() {
        PageResult<?> common = new PageResult<>(List.of(), 0L, 0, 0);
        CredRequests.Paging paging = CredRequests.normalizePage(null, null);

        assertThat(paging.page()).isEqualTo(common.page());
        assertThat(paging.pageSize()).isEqualTo(common.pageSize());
    }

    @Test
    void normalizedValuesEqualPageResultConstructorForEveryInput() {
        int[] pages = {-5, 0, 1, 3};
        int[] sizes = {-1, 0, 1, 20, 37, 100, 500, 1000};
        for (int page : pages) {
            for (int size : sizes) {
                PageResult<?> common = new PageResult<>(List.of(), 0L, page, size);
                CredRequests.Paging paging = CredRequests.normalizePage(page, size);

                assertThat(paging.page())
                        .as("page=%d pageSize=%d 的页码必须等于 PageResult 构造器结果", page, size)
                        .isEqualTo(common.page());
                assertThat(paging.pageSize())
                        .as("page=%d pageSize=%d 的页大小必须等于 PageResult 构造器结果", page, size)
                        .isEqualTo(common.pageSize());
            }
        }
    }

    @Test
    void helperDoesNotClampLocally() throws IOException {
        String source = Files.readString(sourceFile());

        assertThat(source)
                .as("分页归一必须只经 PageResult 构造器（design D10），本类不得自带夹紧/默认值")
                .doesNotContain("Math.min")
                .doesNotContain("Math.max")
                .doesNotContain("MAX_PAGE_SIZE")
                .doesNotContain("DEFAULT_PAGE");
    }

    private static Path sourceFile() {
        Path moduleRelative = Path.of("src/main/java/com/msz/cred/controller/support/CredRequests.java");
        return Files.exists(moduleRelative)
                ? moduleRelative
                : Path.of("services/cred/src/main/java/com/msz/cred/controller/support/CredRequests.java");
    }
}
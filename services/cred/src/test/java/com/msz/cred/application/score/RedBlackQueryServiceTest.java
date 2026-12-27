package com.msz.cred.application.score;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.RedBlackPageSummary;
import com.msz.cred.pojo.bo.RedBlackSummary;
import com.msz.cred.pojo.entity.RedBlack;
import com.msz.cred.repository.RedBlackDao;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link RedBlackQueryService} 单测（CRED-14）：三条件组合筛选、分页换算与夹紧边界、非法枚举 1002。
 */
class RedBlackQueryServiceTest {

    private ScoreTestSupport.FakeRedBlackDao redBlackDao;
    private RedBlackQueryService service;

    @BeforeEach
    void setUp() {
        redBlackDao = new ScoreTestSupport.FakeRedBlackDao();
        redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", 1L, "RED", "90", "餐饮"));
        redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", 2L, "BLACK", "55", "餐饮"));
        redBlackDao.seed(ScoreTestSupport.redBlack("PERSON", 3L, "RED", "86", null));
        redBlackDao.seed(ScoreTestSupport.redBlack("SUPPLIER", 4L, "RED", "95", null));
        service = new RedBlackQueryService(redBlackDao);
    }

    @Test
    @DisplayName("listType=RED：只返回红榜")
    void filtersByListType() {
        RedBlackPageSummary page = service.page(null, "RED", null, 1, 20);

        assertThat(page.list()).hasSize(3);
        assertThat(page.list()).extracting(RedBlackSummary::listType).containsOnly("RED");
        assertThat(page.total()).isEqualTo(3);
    }

    @Test
    @DisplayName("type=MERCHANT：只返回商户榜")
    void filtersBySubjectType() {
        RedBlackPageSummary page = service.page("merchant", null, null, 1, 20);

        assertThat(page.list()).hasSize(2);
        assertThat(page.list()).extracting(RedBlackSummary::subjectType).containsOnly("MERCHANT");
    }

    @Test
    @DisplayName("三条件组合：MERCHANT + RED + 餐饮 命中 1 条")
    void filtersByCombination() {
        RedBlackPageSummary page = service.page("MERCHANT", "RED", "餐饮", 1, 20);

        assertThat(page.total()).isEqualTo(1);
        assertThat(page.list()).singleElement()
                .satisfies(item -> {
                    assertThat(item.subjectId()).isEqualTo("m_1");
                    assertThat(item.listType()).isEqualTo("RED");
                    assertThat(item.score()).isEqualByComparingTo("90");
                });
    }

    @Test
    @DisplayName("空字符串筛选值按不过滤处理")
    void blankFiltersAreIgnored() {
        assertThat(service.page(" ", "  ", "  ", 1, 20).total()).isEqualTo(4);
    }

    @Test
    @DisplayName("分页：页码换算 offset，总数与页大小原样回传（服务内不二次夹紧）")
    void pagingMapsToOffsetWithoutSecondClamp() {
        RedBlackPageSummary first = service.page(null, null, null, 1, 2);
        assertThat(first.list()).hasSize(2);
        assertThat(first).satisfies(page -> {
            assertThat(page.page()).isEqualTo(1);
            assertThat(page.pageSize()).isEqualTo(2);
            assertThat(page.total()).isEqualTo(4);
        });

        RedBlackPageSummary second = service.page(null, null, null, 2, 2);
        assertThat(second.list()).hasSize(2);
        assertThat(second.list()).extracting(RedBlackSummary::subjectId)
                .containsExactly("p_3", "4");

        RedBlackPageSummary oversized = service.page(null, null, null, 1, 200);
        assertThat(oversized.pageSize())
                .as("夹紧由公共层 PageResult 完成，应用层只回传归一后的值")
                .isEqualTo(200);
    }

    @Test
    @DisplayName("page=Integer.MAX_VALUE：offset 用 long 计算且越界不查分页查询，返回空页 + 正确 total")
    void overflowPageReturnsEmptyPageWithoutPagingQuery() {
        RedBlackDao dao = mock(RedBlackDao.class);
        when(dao.count(null, null, null)).thenReturn(4L);

        RedBlackPageSummary page = new RedBlackQueryService(dao)
                .page(null, null, null, Integer.MAX_VALUE, 100);

        assertThat(page.list()).isEmpty();
        assertThat(page.total()).isEqualTo(4L);
        assertThat(page.page()).isEqualTo(Integer.MAX_VALUE);
        assertThat(page.pageSize()).isEqualTo(100);
        verify(dao, never()).selectPageWithTotal(any(), any(), any(), anyInt(), anyInt());
        verify(dao).count(null, null, null);
    }

    @Test
    @DisplayName("非首页且空页：窗口函数无行，回退 count 取正确 total")
    void pageBeyondEndFallsBackToCount() {
        RedBlackPageSummary page = service.page(null, null, null, 3, 2);

        assertThat(page.list()).isEmpty();
        assertThat(page.total()).isEqualTo(4L);
        assertThat(page.page()).isEqualTo(3);
    }

    @Test
    @DisplayName("对外主体号：MERCHANT → m_、PERSON → p_、SUPPLIER 裸号")
    void formatsSubjectNoByType() {
        assertThat(service.page(null, null, null, 1, 20).list())
                .extracting(RedBlackSummary::subjectId)
                .containsExactly("m_1", "m_2", "p_3", "4");
    }

    @Test
    @DisplayName("榜单字段：名称/原因透传，updatedAt 为 ISO instant")
    void mapsItemFields() {
        RedBlackSummary item = service.page("MERCHANT", "RED", "餐饮", 1, 20).list().get(0);

        assertThat(item.name()).isEqualTo("旧*名称");
        assertThat(item.reason()).isEqualTo("旧原因");
        assertThat(item.updatedAt()).isEqualTo("2026-11-20T02:30:00Z");
    }

    @Test
    @DisplayName("type / listType 非法枚举 → 1002")
    void invalidEnumReturns1002() {
        assertThatThrownBy(() -> service.page("SHOP", null, null, 1, 20))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
        assertThatThrownBy(() -> service.page(null, "GREEN", null, 1, 20))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
    }

    @Test
    @DisplayName("P-19：结果不含排队/分流字段（字段集就是契约 RedBlackItem 的 7 个键）")
    void noQueueOrDispatchFields() {
        RedBlackSummary item = service.page(null, null, null, 1, 20).list().get(0);

        assertThat(RedBlackSummary.class.getRecordComponents())
                .extracting(component -> component.getName())
                .containsExactly("subjectId", "name", "subjectType", "score", "listType",
                        "reason", "updatedAt");
    }

    @Test
    @DisplayName("空库：返回空列表 + total=0，不抛错")
    void emptyPageIsValid() {
        assertThat(new RedBlackQueryService(new ScoreTestSupport.FakeRedBlackDao())
                .page(null, null, null, 1, 20))
                .satisfies(page -> {
                    assertThat(page.list()).isEmpty();
                    assertThat(page.total()).isZero();
                });
    }

    @Test
    @DisplayName("未知主体类型的存量行：主体号按裸十进制输出，不臆造前缀")
    void unknownStoredSubjectTypeFallsBackToRawId() {
        RedBlack row = ScoreTestSupport.redBlack("LEGACY", 77L, "RED", "90", null);
        redBlackDao.seed(row);

        assertThat(service.page(null, "RED", null, 1, 20).list())
                .extracting(RedBlackSummary::subjectId)
                .contains("77");
    }
}

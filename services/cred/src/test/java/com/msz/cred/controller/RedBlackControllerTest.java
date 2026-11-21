package com.msz.cred.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.msz.common.api.ApiConventions;
import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.TraceId;
import com.msz.cred.application.score.RedBlackQueryService;
import com.msz.cred.application.score.ScoreTestSupport;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.vo.RedBlackItemView;
import com.msz.cred.pojo.vo.RedBlackPageView;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * {@link RedBlackController} 单测（CRED-14）：组合筛选、分页夹紧（{@code pageSize=200 → 100}）、
 * P-19 无排队/分流字段、P-14 时间窗参数被忽略。
 */
class RedBlackControllerTest {

    private static final List<String> FORBIDDEN_FIELD_KEYWORDS =
            List.of("queue", "queued", "dispatch", "waiting", "wait", "shunt", "redirect");

    private RedBlackController controller;

    @BeforeEach
    void setUp() {
        ScoreTestSupport.FakeRedBlackDao redBlackDao = new ScoreTestSupport.FakeRedBlackDao();
        redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", 1L, "RED", "90", "餐饮"));
        redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", 2L, "BLACK", "55", "餐饮"));
        redBlackDao.seed(ScoreTestSupport.redBlack("PERSON", 3L, "RED", "86", null));
        controller = new RedBlackController(new RedBlackQueryService(redBlackDao));
    }

    @Test
    @DisplayName("listType=RED：只返回红榜")
    void listTypeRedReturnsOnlyRed() {
        Envelope<RedBlackPageView> envelope =
                controller.list(null, null, null, "RED", null, request("trace-100"));

        assertThat(envelope.code()).isZero();
        assertThat(envelope.traceId()).isEqualTo("trace-100");
        assertThat(envelope.data().list()).hasSize(2);
        assertThat(envelope.data().list()).extracting(RedBlackItemView::listType).containsOnly("RED");
    }

    @Test
    @DisplayName("分页夹紧：pageSize=200 → 100 且不报错")
    void pageSizeIsClampedByCommonLayer() {
        Envelope<RedBlackPageView> envelope =
                controller.list(1, 200, null, null, null, request(null));

        assertThat(envelope.code()).isZero();
        assertThat(envelope.data().pageSize()).isEqualTo(ApiConventions.MAX_PAGE_SIZE).isEqualTo(100);
        assertThat(envelope.data().page()).isEqualTo(1);
        assertThat(envelope.data().total()).isEqualTo(3);
    }

    @Test
    @DisplayName("分页缺省：page/pageSize 为空 → 公共层默认 1 / 20")
    void pagingDefaults() {
        RedBlackPageView page = controller.list(null, null, null, null, null, request(null)).data();

        assertThat(page.page()).isEqualTo(ApiConventions.DEFAULT_PAGE);
        assertThat(page.pageSize()).isEqualTo(ApiConventions.DEFAULT_PAGE_SIZE);
    }

    @Test
    @DisplayName("组合筛选：type=MERCHANT + listType=BLACK + category=餐饮 命中 1 条")
    void combinedFilters() {
        RedBlackPageView page =
                controller.list(1, 20, "MERCHANT", "BLACK", "餐饮", request(null)).data();

        assertThat(page.total()).isEqualTo(1);
        assertThat(page.list()).singleElement().satisfies(item -> {
            assertThat(item.subjectId()).isEqualTo("m_2");
            assertThat(item.listType()).isEqualTo("BLACK");
        });
    }

    @Test
    @DisplayName("P-14：传入 from/to 时间窗参数被忽略，结果与不传一致")
    void timeWindowParametersAreIgnored() {
        MockHttpServletRequest withTimeWindow = request(null);
        withTimeWindow.addParameter("from", "2020-01-01T00:00:00Z");
        withTimeWindow.addParameter("to", "2020-12-31T23:59:59Z");

        RedBlackPageView withParams =
                controller.list(null, null, null, null, null, withTimeWindow).data();
        RedBlackPageView withoutParams =
                controller.list(null, null, null, null, null, request(null)).data();

        assertThat(withParams).isEqualTo(withoutParams);
        assertThat(withParams.total()).isEqualTo(3);
    }

    @Test
    @DisplayName("P-14：控制器签名不声明任何时间窗参数")
    void controllerDoesNotDeclareTimeWindowParameters() throws NoSuchMethodException {
        Method list = RedBlackController.class.getMethod("list", Integer.class, Integer.class,
                String.class, String.class, String.class,
                jakarta.servlet.http.HttpServletRequest.class);

        assertThat(Arrays.stream(list.getParameters())
                .map(parameter -> parameter.getName())
                .toList())
                .doesNotContain("from", "to")
                .contains("page", "pageSize", "type", "listType", "category");
    }

    @Test
    @DisplayName("P-19：响应 View 不含排队/分流字段")
    void viewHasNoQueueOrDispatchFields() {
        assertThat(componentNames(RedBlackItemView.class))
                .doesNotContainAnyElementsOf(FORBIDDEN_FIELD_KEYWORDS)
                .containsExactly("subjectId", "name", "subjectType", "score", "listType", "reason",
                        "updatedAt");
        assertThat(componentNames(RedBlackPageView.class))
                .doesNotContainAnyElementsOf(FORBIDDEN_FIELD_KEYWORDS)
                .containsExactly("list", "total", "page", "pageSize");
    }

    @Test
    @DisplayName("非法 listType → 1002")
    void invalidListTypeReturns1002() {
        assertThatThrownBy(() -> controller.list(null, null, null, "GREEN", null, request(null)))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
    }

    private static List<String> componentNames(Class<?> type) {
        return Arrays.stream(type.getRecordComponents())
                .map(RecordComponent::getName)
                .toList();
    }

    private static MockHttpServletRequest request(String traceId) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        if (traceId != null) {
            request.addHeader(TraceId.HEADER_NAME, traceId);
        }
        return request;
    }
}
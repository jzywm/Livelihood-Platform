package com.msz.cred.application.score;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.cred.domain.service.MaskingPolicy;
import com.msz.cred.pojo.entity.RedBlack;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * {@link RedBlackRefreshService} 单测（任务 5.4 / design D8）：
 * {@code 90 → RED}、{@code 55 → BLACK}、{@code 70 → 落榜删除}、重复刷新幂等（行数不增、同主体至多 1 行）。
 *
 * <p>红黑榜替身按 {@code uk(subject_type, subject_id)} 语义执行 upsert / 删除，因此「行数不增」是
 * 真实受唯一键约束的结果，不是对调用次数的间接推断。</p>
 */
class RedBlackRefreshServiceTest {

    private ScoreTestSupport.FakeCreditScoreDao creditScoreDao;
    private ScoreTestSupport.FakeRedBlackDao redBlackDao;
    private ScoreTestSupport.FakeMerchantDao merchantDao;
    private ScoreTestSupport.FakePersonDao personDao;
    private RedBlackRefreshService service;

    @BeforeEach
    void setUp() {
        creditScoreDao = new ScoreTestSupport.FakeCreditScoreDao();
        redBlackDao = new ScoreTestSupport.FakeRedBlackDao();
        merchantDao = new ScoreTestSupport.FakeMerchantDao();
        personDao = new ScoreTestSupport.FakePersonDao();
        service = new RedBlackRefreshService(creditScoreDao, redBlackDao, merchantDao, personDao,
                new ScoreTestSupport.FakeIdGenerator());
    }

    @Test
    @DisplayName("90 → 红榜（RED + 红榜原因 + 脱敏名称 + 品类）")
    void highScoreGoesRed() {
        merchantDao.put(ScoreTestSupport.merchant(1L, 101L, "张记饭馆", "餐饮"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 1L, "90"));

        int upserted = service.refresh();

        assertThat(upserted).isEqualTo(1);
        RedBlack row = redBlackDao.bySubject("MERCHANT", 1L);
        assertThat(row).isNotNull();
        assertThat(row.getListType()).isEqualTo("RED");
        assertThat(row.getScore()).isEqualByComparingTo("90");
        assertThat(row.getReason()).isEqualTo(RedBlackRefreshService.RED_REASON);
        assertThat(row.getReason()).isEqualTo("信用分≥85 入红榜");
        assertThat(row.getName()).isEqualTo(MaskingPolicy.maskName("张记饭馆"));
        assertThat(row.getName()).isNotEqualTo("张记饭馆");
        assertThat(row.getCategory()).isEqualTo("餐饮");
        assertThat(row.getRedblackId()).isPositive();
        assertThat(row.getEffectiveAt()).isNotNull().isEqualTo(row.getUpdatedAt());
    }

    @Test
    @DisplayName("55 → 黑榜（BLACK + 黑榜原因）")
    void lowScoreGoesBlack() {
        merchantDao.put(ScoreTestSupport.merchant(2L, 102L, "李四便利店", "零售"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 2L, "55"));

        service.refresh();

        RedBlack row = redBlackDao.bySubject("MERCHANT", 2L);
        assertThat(row).isNotNull();
        assertThat(row.getListType()).isEqualTo("BLACK");
        assertThat(row.getReason()).isEqualTo(RedBlackRefreshService.BLACK_REASON);
        assertThat(row.getReason()).isEqualTo("信用分<60 入黑榜");
    }

    @Test
    @DisplayName("70 → 落榜：该主体榜单行被删除")
    void middleScoreFallsOffList() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 3L, "70"));
        redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", 3L, "RED", "90", "餐饮"));

        int upserted = service.refresh();

        assertThat(upserted).isZero();
        assertThat(redBlackDao.bySubject("MERCHANT", 3L)).isNull();
        assertThat(redBlackDao.rowCount()).isZero();
        assertThat(redBlackDao.lastRemovalCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("一次刷新：90 上榜、55 上榜、70 落榜，行数恰为 2（同主体至多 1 行）")
    void oneRefreshKeepsExactlyOneRowPerSubject() {
        merchantDao.put(ScoreTestSupport.merchant(1L, 101L, "张记饭馆", "餐饮"));
        merchantDao.put(ScoreTestSupport.merchant(2L, 102L, "李四便利店", "零售"));
        merchantDao.put(ScoreTestSupport.merchant(3L, 103L, "王五小吃", "餐饮"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 1L, "90"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 2L, "55"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 3L, "70"));
        redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", 3L, "BLACK", "50", "餐饮"));

        service.refresh();

        assertThat(redBlackDao.rowCount()).isEqualTo(2);
        assertThat(redBlackDao.bySubject("MERCHANT", 1L).getListType()).isEqualTo("RED");
        assertThat(redBlackDao.bySubject("MERCHANT", 2L).getListType()).isEqualTo("BLACK");
        assertThat(redBlackDao.bySubject("MERCHANT", 3L)).isNull();
    }

    @Test
    @DisplayName("重复刷新幂等：行数不增，同一主体仍只有 1 行")
    void repeatedRefreshIsIdempotent() {
        merchantDao.put(ScoreTestSupport.merchant(1L, 101L, "张记饭馆", "餐饮"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 1L, "90"));

        service.refresh();
        int firstCount = redBlackDao.rowCount();
        RedBlack first = redBlackDao.bySubject("MERCHANT", 1L);

        service.refresh();
        service.refresh();

        assertThat(redBlackDao.rowCount()).isEqualTo(firstCount).isEqualTo(1);
        RedBlack refreshed = redBlackDao.bySubject("MERCHANT", 1L);
        assertThat(refreshed).isNotNull();
        assertThat(refreshed.getListType()).isEqualTo(first.getListType());
        assertThat(redBlackDao.lastUpsertCount()).isEqualTo(1);
        assertThat(redBlackDao.lastRemovalCount()).isZero();
    }

    @Test
    @DisplayName("榜单类型反转（RED → BLACK）只覆盖同一行，不新增")
    void listTypeFlipOverwritesSameRow() {
        merchantDao.put(ScoreTestSupport.merchant(1L, 101L, "张记饭馆", "餐饮"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 1L, "90"));
        service.refresh();
        assertThat(redBlackDao.bySubject("MERCHANT", 1L).getListType()).isEqualTo("RED");

        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 1L, "40"));
        service.refresh();

        assertThat(redBlackDao.rowCount()).isEqualTo(1);
        assertThat(redBlackDao.bySubject("MERCHANT", 1L).getListType()).isEqualTo("BLACK");
        assertThat(redBlackDao.bySubject("MERCHANT", 1L).getScore()).isEqualByComparingTo("40");
    }

    @Test
    @DisplayName("人员主体：名称取 person.name 脱敏")
    void personNameIsMasked() {
        personDao.put(ScoreTestSupport.person(9L, 909L, "李伟华"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("PERSON", 9L, "88"));

        service.refresh();

        RedBlack row = redBlackDao.bySubject("PERSON", 9L);
        assertThat(row.getName()).isEqualTo(MaskingPolicy.maskName("李伟华")).isEqualTo("李*华");
        assertThat(row.getCategory()).isNull();
    }

    @Test
    @DisplayName("供应商主体：无名称权威来源，退化为编号脱敏串（不含明文/编号原值）")
    void supplierNameFallsBackToMaskedId() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("SUPPLIER", 41L, "95"));

        service.refresh();

        RedBlack row = redBlackDao.bySubject("SUPPLIER", 41L);
        assertThat(row.getName()).isEqualTo(MaskingPolicy.maskName("41")).isEqualTo("4*");
        assertThat(row.getName()).doesNotContain("41");
        assertThat(row.getCategory()).isNull();
    }

    @Test
    @DisplayName("档案缺失：名称退化为编号脱敏串，不写 L1/L2 明文，榜单仍生成")
    void missingProfileStillProducesMaskedRow() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 77L, "91"));

        service.refresh();

        RedBlack row = redBlackDao.bySubject("MERCHANT", 77L);
        assertThat(row).isNotNull();
        assertThat(row.getName()).isEqualTo(MaskingPolicy.maskName("77"));
    }

    @Test
    @DisplayName("阈值边界：85 进红榜、60 落榜（既非红也非黑）")
    void thresholdBoundaries() {
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 85L, "85"));
        creditScoreDao.put(ScoreTestSupport.scoreRow("MERCHANT", 60L, "60"));
        redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", 60L, "RED", "90", "餐饮"));

        service.refresh();

        assertThat(redBlackDao.bySubject("MERCHANT", 85L).getListType()).isEqualTo("RED");
        assertThat(redBlackDao.bySubject("MERCHANT", 60L)).isNull();
    }

    @Test
    @DisplayName("无候选且无存量行：不触发任何写事务")
    void nothingToDoSkipsWrite() {
        assertThat(service.refresh()).isZero();
        assertThat(redBlackDao.refreshCalls()).isZero();
        assertThat(redBlackDao.rowCount()).isZero();
    }

    @Test
    @DisplayName("存量行跨两页也能全部识别为落榜（分页扫描不遗漏）")
    void removalScanReadsAllPages() {
        for (long id = 1; id <= 101; id++) {
            redBlackDao.seed(ScoreTestSupport.redBlack("MERCHANT", id, "RED", "90", "餐饮"));
        }

        service.refresh();

        assertThat(redBlackDao.rowCount()).isZero();
        assertThat(redBlackDao.lastRemovalCount()).isEqualTo(101);
    }
}
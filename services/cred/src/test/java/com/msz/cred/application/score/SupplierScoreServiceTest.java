package com.msz.cred.application.score;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.cred.domain.service.ScoreDimPolicy;
import com.msz.cred.domain.service.ScoreDimPolicy.DimValue;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CreditScoreSummary;
import com.msz.cred.pojo.bo.ScoreDimItem;
import com.msz.cred.pojo.bo.SupplierScoreResult;
import com.msz.cred.pojo.dto.SupplierScoreRequest;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.CreditScoreMapper;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

/**
 * {@link SupplierScoreService} 单测（CRED-15）：首次写入 / 重复回写不新增主体 / {@code trusted} 透传 /
 * 四维 {@code dims} 原样落库与回读 / CRED 不自算供应商分。
 *
 * <p><b>不依赖真实 MySQL / Redis</b>（spec「质量门禁与契约只读」）：</p>
 * <ul>
 *   <li>数据面用内存替身 {@link RecordingCreditScoreDao}（与 {@code CreditScoreMapper#upsert} 同构的
 *       {@code (subject_type, subject_id)} 覆盖语义）；</li>
 *   <li>「调用的确实是 upsert 方法」用真实 {@link CreditScoreDao} + Mockito 伪造 MyBatis 会话断言：
 *       {@code mapper.upsert(...)} 被调用、{@code mapper.updateWithVersion(...)} 从不被调用，
 *       即不是「先查再插」也不是版本锁更新。</li>
 * </ul>
 */
class SupplierScoreServiceTest {

    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 21, 10, 30, 0);
    private static final String SUPPLIER_ID = "9001";

    private RecordingCreditScoreDao creditScoreDao;
    private SupplierScoreService service;

    @BeforeEach
    void setUp() {
        creditScoreDao = new RecordingCreditScoreDao();
        service = new SupplierScoreService(creditScoreDao);
    }

    @Test
    @DisplayName("首次回写：(SUPPLIER, supplierId) 建行，score/dims 按请求落库、updated_source=TRACE、trusted 缺省 false")
    void firstWriteCreatesSupplierRowWithTraceSourceAndUntrustedByDefault() {
        SupplierScoreResult result = service.writeBack(request(SUPPLIER_ID, "82.50", fourDims(), null), NOW);

        assertThat(creditScoreDao.rowCount()).isEqualTo(1);
        CreditScore row = creditScoreDao.row("SUPPLIER", 9001L);
        assertThat(row.getSubjectType()).isEqualTo("SUPPLIER");
        assertThat(row.getSubjectId()).isEqualTo(9001L);
        assertThat(row.getScore()).isEqualByComparingTo("82.50");
        assertThat(row.getUpdatedSource()).isEqualTo(SupplierScoreService.SOURCE_TRACE);
        assertThat(row.isTrusted()).isFalse();
        assertThat(row.getVersion()).isZero();
        assertThat(row.getDeductions()).isEqualTo("[]");
        assertThat(row.getUpdatedAt()).isEqualTo(NOW);

        assertThat(result.supplierId()).isEqualTo("9001");
        assertThat(result.score()).isEqualByComparingTo("82.50");
        assertThat(result.trusted()).isFalse();
        assertThat(result.updatedAt()).isEqualTo("2026-11-21T02:30:00Z");
        assertThat(result.dims()).hasSize(4);
    }

    @Test
    @DisplayName("重复回写：写方法被调用两次，但只覆盖同一行——行数仍为 1，分数取最后一次")
    void repeatWriteBackKeepsOneRowAndLastScoreWins() {
        service.writeBack(request(SUPPLIER_ID, "82.50", fourDims(), true), NOW);
        service.writeBack(request(SUPPLIER_ID, "91.25", fourDims(), false), NOW.plusMinutes(5));

        assertThat(creditScoreDao.saveScoreCalls()).isEqualTo(2);
        assertThat(creditScoreDao.rowCount()).isEqualTo(1);
        CreditScore row = creditScoreDao.row("SUPPLIER", 9001L);
        assertThat(row.getScore()).isEqualByComparingTo("91.25");
        assertThat(row.isTrusted()).isFalse();
        assertThat(row.getUpdatedAt()).isEqualTo(NOW.plusMinutes(5));
        // 首次建行 version=0，重复回写由 upsert 自增 1（不新增行）。
        assertThat(row.getVersion()).isEqualTo(1);
    }

    @Test
    @DisplayName("重复回写走的是 upsert 口径：DAO 收到 expectedVersion=null，实际调用 mapper.upsert 而非版本锁更新")
    void repeatWriteBackUsesUpsertNotVersionLock() {
        SqlSessionFactory sessionFactory = mock(SqlSessionFactory.class);
        SqlSession session = mock(SqlSession.class);
        CreditScoreMapper mapper = mock(CreditScoreMapper.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(CreditScoreMapper.class)).thenReturn(mapper);
        when(mapper.upsert(any())).thenReturn(1);
        SupplierScoreService realDaoService = new SupplierScoreService(new CreditScoreDao(sessionFactory));

        realDaoService.writeBack(request(SUPPLIER_ID, "70.00", fourDims(), null), NOW);
        realDaoService.writeBack(request(SUPPLIER_ID, "75.00", fourDims(), null), NOW.plusMinutes(1));

        ArgumentCaptor<CreditScore> captor = ArgumentCaptor.forClass(CreditScore.class);
        verify(mapper, times(2)).upsert(captor.capture());
        verify(mapper, never()).updateWithVersion(any(), anyInt());
        verify(session, times(2)).commit();

        List<CreditScore> written = captor.getAllValues();
        assertThat(written).hasSize(2);
        assertThat(written).allSatisfy(row -> {
            assertThat(row.getSubjectType()).isEqualTo("SUPPLIER");
            assertThat(row.getSubjectId()).isEqualTo(9001L);
            assertThat(row.getUpdatedSource()).isEqualTo("TRACE");
        });
        assertThat(written.get(1).getScore()).isEqualByComparingTo("75.00");
    }

    @Test
    @DisplayName("trusted 透传：报文 trusted=true 时落库与响应均为 true；不传时均为 false")
    void trustedPassesThroughToStorageAndResponse() {
        SupplierScoreResult trusted = service.writeBack(request(SUPPLIER_ID, "88.00", fourDims(), true), NOW);

        assertThat(creditScoreDao.row("SUPPLIER", 9001L).isTrusted()).isTrue();
        assertThat(trusted.trusted()).isTrue();

        SupplierScoreResult untrusted = service.writeBack(request("9002", "60.00", fourDims(), null), NOW);

        assertThat(creditScoreDao.row("SUPPLIER", 9002L).isTrusted()).isFalse();
        assertThat(untrusted.trusted()).isFalse();
    }

    @Test
    @DisplayName("四维 dims 原样落库与回读：JSON 键值逐项一致，不被两维默认值覆盖")
    void fourDimsAreStoredAndReadBackVerbatim() {
        service.writeBack(request(SUPPLIER_ID, "80.00", fourDims(), true), NOW);

        CreditScore row = creditScoreDao.row("SUPPLIER", 9001L);
        List<DimValue> stored = ScoreDimPolicy.parseDims(row.getDims());
        assertThat(stored).hasSize(4);
        assertThat(stored).extracting(DimValue::name)
                .containsExactly("资质", "履约", "口碑", "贡献");
        assertThat(stored).extracting(DimValue::weight)
                .containsExactly(new BigDecimal("0.30"), new BigDecimal("0.30"),
                        new BigDecimal("0.30"), new BigDecimal("0.10"));
        assertThat(stored).extracting(DimValue::score)
                .containsExactly(new BigDecimal("90.00"), new BigDecimal("85.50"),
                        new BigDecimal("70.00"), new BigDecimal("60.00"));

        CreditScoreSummary readBack = CreditScoreSummaryFactory.of(row);
        assertThat(readBack.subjectType()).isEqualTo("SUPPLIER");
        assertThat(readBack.subjectId()).isEqualTo("9001");
        assertThat(readBack.dims()).hasSize(4);
        assertThat(readBack.dims()).extracting(ScoreDimItem::name)
                .containsExactly("资质", "履约", "口碑", "贡献");
        assertThat(readBack.dims()).extracting(ScoreDimItem::score)
                .containsExactly(new BigDecimal("90.00"), new BigDecimal("85.50"),
                        new BigDecimal("70.00"), new BigDecimal("60.00"));
    }

    @Test
    @DisplayName("维度 weight 缺省（契约非必填）：仍原样落库，不补默认权重")
    void dimensionWeightIsOptional() {
        List<SupplierScoreRequest.Dim> dims = List.of(
                new SupplierScoreRequest.Dim("资质", null, new BigDecimal("90.00")));

        service.writeBack(request(SUPPLIER_ID, "90.00", dims, null), NOW);

        List<DimValue> stored = ScoreDimPolicy.parseDims(creditScoreDao.row("SUPPLIER", 9001L).getDims());
        assertThat(stored).hasSize(1);
        assertThat(stored.get(0).name()).isEqualTo("资质");
        assertThat(stored.get(0).weight()).isNull();
        assertThat(stored.get(0).score()).isEqualByComparingTo("90.00");
    }

    @Test
    @DisplayName("写入时间未注入时取当前时间：updatedAt 不落空、仍按 ISO instant 输出")
    void nullWriteTimeFallsBackToCurrentTime() {
        SupplierScoreResult result = service.writeBack(request(SUPPLIER_ID, "80.00", fourDims(), null), null);

        assertThat(creditScoreDao.row("SUPPLIER", 9001L).getUpdatedAt()).isNotNull();
        assertThat(result.updatedAt()).isNotBlank().endsWith("Z");
    }

    @Test
    @DisplayName("CRED 不自算供应商分：传入什么分数就存什么分数，不按 dims 反推、不夹紧")
    void storesScoreAsGivenWithoutRecalculatingFromDims() {
        // 四维权重和 1，但加权值（≈83.95）与报文总分 42.75 明显不同：若实现里存在「按公式重算」分支，
        // 落库/回显就会变成加权值而不是 42.75。
        SupplierScoreResult result = service.writeBack(request(SUPPLIER_ID, "42.75", fourDims(), true), NOW);

        assertThat(creditScoreDao.row("SUPPLIER", 9001L).getScore()).isEqualByComparingTo("42.75");
        assertThat(result.score()).isEqualByComparingTo("42.75");
        assertThat(weightedSum(creditScoreDao.row("SUPPLIER", 9001L))).isNotEqualByComparingTo("42.75");
    }

    @Test
    @DisplayName("必填项缺失（supplierId / score / dims 及维度 name / score）→ 1001，且不写库")
    void missingRequiredFieldsAreRejectedWith1001() {
        assertMissing(() -> service.writeBack(request(null, "80.00", fourDims(), null), NOW));
        assertMissing(() -> service.writeBack(request("  ", "80.00", fourDims(), null), NOW));
        assertMissing(() -> service.writeBack(request(SUPPLIER_ID, null, fourDims(), null), NOW));
        assertMissing(() -> service.writeBack(request(SUPPLIER_ID, "80.00", null, null), NOW));
        assertMissing(() -> service.writeBack(request(SUPPLIER_ID, "80.00", List.of(), null), NOW));
        assertMissing(() -> service.writeBack(request(SUPPLIER_ID, "80.00",
                List.of(new SupplierScoreRequest.Dim(" ", new BigDecimal("0.3"), new BigDecimal("80"))),
                null), NOW));
        assertMissing(() -> service.writeBack(request(SUPPLIER_ID, "80.00",
                List.of(new SupplierScoreRequest.Dim("资质", new BigDecimal("0.3"), null)), null), NOW));

        assertThat(creditScoreDao.saveScoreCalls()).isZero();
        assertThat(creditScoreDao.rowCount()).isZero();
    }

    @Test
    @DisplayName("supplierId 非十进制 → 1002（与 GET /cred/scores/{supplierId} 同一解析口径），且不写库")
    void invalidSupplierIdIsRejectedWith1002() {
        assertThatThrownBy(() -> service.writeBack(request("sup_abc", "80.00", fourDims(), null), NOW))
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_FORMAT));
        assertThat(creditScoreDao.saveScoreCalls()).isZero();
    }

    // ---------- 夹具 ----------

    private static SupplierScoreRequest request(String supplierId, String score,
                                                List<SupplierScoreRequest.Dim> dims, Boolean trusted) {
        return new SupplierScoreRequest(supplierId,
                score == null ? null : new BigDecimal(score), dims, trusted);
    }

    /** 契约四维（资质 30% / 履约 30% / 口碑 30% / 贡献 10%，T-05 公式口径）。 */
    private static List<SupplierScoreRequest.Dim> fourDims() {
        return List.of(
                new SupplierScoreRequest.Dim("资质", new BigDecimal("0.30"), new BigDecimal("90.00")),
                new SupplierScoreRequest.Dim("履约", new BigDecimal("0.30"), new BigDecimal("85.50")),
                new SupplierScoreRequest.Dim("口碑", new BigDecimal("0.30"), new BigDecimal("70.00")),
                new SupplierScoreRequest.Dim("贡献", new BigDecimal("0.10"), new BigDecimal("60.00")));
    }

    /** 库内 dims 的加权值（仅用于证明总分不是由 dims 反推出来的）。 */
    private static BigDecimal weightedSum(CreditScore row) {
        BigDecimal sum = BigDecimal.ZERO;
        for (DimValue dim : ScoreDimPolicy.parseDims(row.getDims())) {
            if (dim.weight() != null) {
                sum = sum.add(dim.weight().multiply(dim.score()));
            }
        }
        return sum;
    }

    private static void assertMissing(ThrowingCall call) {
        assertThatThrownBy(call::run)
                .isInstanceOfSatisfying(CredBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PARAM_MISSING));
    }

    @FunctionalInterface
    private interface ThrowingCall {
        void run();
    }

    /**
     * 内存 {@code credit_score} 替身：与 {@code CreditScoreMapper#upsert} 同构的联合主键覆盖语义
     * （存在则覆盖分值/维度/trusted 并自增 version，不存在则插入 version）。
     */
    private static final class RecordingCreditScoreDao extends CreditScoreDao {

        private final Map<String, CreditScore> rows = new LinkedHashMap<>();
        private final List<Integer> expectedVersions = new ArrayList<>();
        private int saveScoreCalls;

        private RecordingCreditScoreDao() {
            super(ScoreTestSupport.unusedSessionFactory());
        }

        @Override
        public void saveScore(CreditScore score, Integer expectedVersion) {
            saveScoreCalls++;
            expectedVersions.add(expectedVersion);
            String key = key(score.getSubjectType(), score.getSubjectId());
            CreditScore existing = rows.get(key);
            if (existing == null) {
                rows.put(key, score);
                return;
            }
            // ON DUPLICATE KEY UPDATE：覆盖并自增 version（不新增行）。
            existing.setScore(score.getScore());
            existing.setDims(score.getDims());
            existing.setDeductions(score.getDeductions());
            existing.setTrusted(score.isTrusted());
            existing.setUpdatedSource(score.getUpdatedSource());
            existing.setUpdatedAt(score.getUpdatedAt());
            existing.setVersion(existing.getVersion() == null ? 1 : existing.getVersion() + 1);
        }

        @Override
        public CreditScore select(String subjectType, long subjectId) {
            return rows.get(key(subjectType, subjectId));
        }

        private CreditScore row(String subjectType, long subjectId) {
            return rows.get(key(subjectType, subjectId));
        }

        private int rowCount() {
            return rows.size();
        }

        private int saveScoreCalls() {
            return saveScoreCalls;
        }

        private static String key(String subjectType, long subjectId) {
            return subjectType + "#" + subjectId;
        }
    }
}
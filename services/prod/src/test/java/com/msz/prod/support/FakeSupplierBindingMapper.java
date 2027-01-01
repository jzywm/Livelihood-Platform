package com.msz.prod.support;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.pojo.entity.SupplierBindingEntity;
import com.msz.prod.repository.SupplierBindingMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@link SupplierBindingMapper} 的测试替身（不连数据库）：内存表 + 与真实表同语义的幂等插入。
 *
 * <p><b>幂等口径复刻</b>：{@code account_id} 是主键，重复 {@link #insert(SupplierBindingEntity)} 命中既有行时
 * 返回 {@code 0} 且<b>不产生第二行、不改写既有绑定</b>（对应 Mapper 与种子脚本的
 * {@code ON DUPLICATE KEY UPDATE account_id = account_id}）。</p>
 *
 * <p><b>只读解析器接线</b>：{@link #resolverFor(FakeSupplierBindingMapper)} 用 Mockito 把
 * {@link SqlSessionFactory#openSession()} / {@link SqlSession#getMapper(Class)} 接到本替身上，
 * 与生产路径「{@code session.getMapper(...)}」保持同形。</p>
 */
public final class FakeSupplierBindingMapper implements SupplierBindingMapper {

    private final Map<Long, SupplierBindingEntity> rows = new LinkedHashMap<>();

    private int insertCalls;

    private int duplicateInsertCalls;

    /** 预置一条绑定行（种子/运维登记的数据）。 */
    public FakeSupplierBindingMapper bind(long accountId, String supplierId, String status) {
        return bind(accountId, supplierId, status, null);
    }

    /**
     * 预置一条带信用主体号权威映射的绑定行（P-66 方案②：{@code cred_subject_id} 由登记方写入）。
     *
     * @param credSubjectId 权威主体号；{@code null} 表示尚未登记（解析点按无信用分降级）
     */
    public FakeSupplierBindingMapper bind(long accountId, String supplierId, String status,
                                          String credSubjectId) {
        rows.put(accountId, copy(accountId, supplierId, status, credSubjectId));
        return this;
    }

    /** 为当前内存表构建解析器（会话替身固定返回本 Mapper）。 */
    public static SupplierBindingResolver resolverFor(FakeSupplierBindingMapper mapper) {
        return new SupplierBindingResolver(sessionFactoryFor(mapper));
    }

    /**
     * 为当前内存表构建 MyBatis 工厂替身（{@code openSession()} / {@code getMapper(...)} 都接到本替身），
     * 供需要 {@code SqlSessionFactory} 的用例（如任务 7.1 的 {@code SupplierAccountQuery}）复用，
     * 与生产路径「{@code session.getMapper(...)}」保持同形。
     */
    public static SqlSessionFactory sessionFactoryFor(FakeSupplierBindingMapper mapper) {
        SqlSessionFactory sessionFactory = mock(SqlSessionFactory.class);
        SqlSession session = mock(SqlSession.class);
        when(sessionFactory.openSession()).thenReturn(session);
        when(session.getMapper(SupplierBindingMapper.class)).thenReturn(mapper);
        return sessionFactory;
    }

    /** 内存行数（断言「不自动建行」与「重复登记不产生第二行」）。 */
    public int rowCount() {
        return rows.size();
    }

    /** {@link #insert(SupplierBindingEntity)} 被调用的次数（含命中的重复登记）。 */
    public int insertCalls() {
        return insertCalls;
    }

    /** 命中既有主键、被幂等吸收的插入次数。 */
    public int duplicateInsertCalls() {
        return duplicateInsertCalls;
    }

    /** 当前行的供应商号（存在时）。 */
    public String supplierIdOf(long accountId) {
        SupplierBindingEntity row = rows.get(accountId);
        return row == null ? null : row.getSupplierId();
    }

    @Override
    public int insert(SupplierBindingEntity binding) {
        insertCalls++;
        if (rows.containsKey(binding.getAccountId())) {
            duplicateInsertCalls++;
            return 0;
        }
        rows.put(binding.getAccountId(),
                copy(binding.getAccountId(), binding.getSupplierId(), binding.getStatus(),
                        binding.getCredSubjectId()));
        return 1;
    }

    @Override
    public SupplierBindingEntity selectByAccountId(long accountId) {
        SupplierBindingEntity row = rows.get(accountId);
        return row == null ? null
                : copy(row.getAccountId(), row.getSupplierId(), row.getStatus(), row.getCredSubjectId());
    }

    @Override
    public List<SupplierBindingEntity> selectBySupplierId(String supplierId, int limit, int offset) {
        List<SupplierBindingEntity> matched = new ArrayList<>();
        for (SupplierBindingEntity row : rows.values()) {
            if (row.getSupplierId() != null && row.getSupplierId().equals(supplierId)) {
                matched.add(copy(row.getAccountId(), row.getSupplierId(), row.getStatus(),
                        row.getCredSubjectId()));
            }
        }
        matched.sort((left, right) -> Long.compare(left.getAccountId(), right.getAccountId()));
        int from = Math.min(Math.max(offset, 0), matched.size());
        int to = Math.min(from + Math.max(limit, 0), matched.size());
        return List.copyOf(matched.subList(from, to));
    }

    @Override
    public List<SupplierBindingEntity> selectAllBySupplierId(String supplierId) {
        List<SupplierBindingEntity> matched = new ArrayList<>();
        for (SupplierBindingEntity row : rows.values()) {
            if (row.getSupplierId() != null && row.getSupplierId().equals(supplierId)) {
                matched.add(copy(row.getAccountId(), row.getSupplierId(), row.getStatus(),
                        row.getCredSubjectId()));
            }
        }
        matched.sort((left, right) -> Long.compare(left.getAccountId(), right.getAccountId()));
        return List.copyOf(matched);
    }

    @Override
    public long countBySupplierId(String supplierId) {
        return rows.values().stream()
                .filter(row -> row.getSupplierId() != null && row.getSupplierId().equals(supplierId))
                .count();
    }

    private static SupplierBindingEntity copy(long accountId, String supplierId, String status,
                                              String credSubjectId) {
        SupplierBindingEntity entity = new SupplierBindingEntity();
        entity.setAccountId(accountId);
        entity.setSupplierId(supplierId);
        entity.setStatus(status);
        entity.setCredSubjectId(credSubjectId);
        entity.setCreatedAt(Instant.parse("2026-11-01T00:00:00Z"));
        entity.setUpdatedAt(Instant.parse("2026-11-01T00:00:00Z"));
        return entity;
    }
}

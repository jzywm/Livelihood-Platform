package com.msz.prod.support;

import com.msz.prod.pojo.entity.InquiryEntity;
import com.msz.prod.repository.InquiryMapper;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * {@link InquiryMapper} 的测试替身（不连数据库）：{@code inquiry} 单表的内存复刻。
 *
 * <p>语义与真实注解 SQL 对齐：{@code supplier_id} / {@code status} 等值过滤、
 * {@code (created_at DESC, inquiry_id DESC)} 排序、{@code inquiry_id} 主键去重；
 * 插入与查询都只碰这一张表（不 UNION、不 JOIN）。</p>
 */
public final class FakeInquiryMapper implements InquiryMapper {

    private final List<InquiryEntity> rows = new ArrayList<>();

    /** 预置一行询价（构造收件箱/隔离数据；{@code respondedAt} 可为空）。 */
    public FakeInquiryMapper seed(String inquiryId, long accountId, String supplierId, String itemId,
                                  String content, String quantity, String budget, String status,
                                  Instant respondedAt, Instant createdAt) {
        InquiryEntity row = new InquiryEntity();
        row.setInquiryId(inquiryId);
        row.setAccountId(accountId);
        row.setSupplierId(supplierId);
        row.setItemId(itemId);
        row.setContent(content);
        row.setQuantity(quantity);
        row.setBudget(budget);
        row.setStatus(status);
        row.setRespondedAt(respondedAt);
        row.setCreatedAt(createdAt);
        rows.add(row);
        return this;
    }

    /** 当前内存行数。 */
    public int rowCount() {
        return rows.size();
    }

    /** 按主键取当前行（只读快照）。 */
    public InquiryEntity row(String inquiryId) {
        return rows.stream()
                .filter(row -> inquiryId.equals(row.getInquiryId()))
                .findFirst()
                .map(FakeInquiryMapper::copy)
                .orElse(null);
    }

    /** 全部行的只读快照（按插入顺序）。 */
    public List<InquiryEntity> rows() {
        return rows.stream().map(FakeInquiryMapper::copy).toList();
    }

    @Override
    public int insert(InquiryEntity inquiry) {
        if (row(inquiry.getInquiryId()) != null) {
            return 0;
        }
        rows.add(copy(inquiry));
        return 1;
    }

    @Override
    public InquiryEntity selectById(String inquiryId) {
        return row(inquiryId);
    }

    @Override
    public List<InquiryEntity> selectByAccount(long accountId, int limit, int offset) {
        return page(rows.stream()
                .filter(row -> row.getAccountId() == accountId)
                .sorted(newestFirst())
                .toList(), limit, offset);
    }

    @Override
    public long countByAccount(long accountId) {
        return rows.stream().filter(row -> row.getAccountId() == accountId).count();
    }

    @Override
    public List<InquiryEntity> selectInbox(String supplierId, int limit, int offset) {
        return page(rows.stream()
                .filter(row -> eq(row.getSupplierId(), supplierId))
                .sorted(newestFirst())
                .toList(), limit, offset);
    }

    @Override
    public List<InquiryEntity> selectInboxByStatus(String supplierId, String status,
                                                   int limit, int offset) {
        return page(rows.stream()
                .filter(row -> eq(row.getSupplierId(), supplierId) && eq(row.getStatus(), status))
                .sorted(newestFirst())
                .toList(), limit, offset);
    }

    @Override
    public long countInbox(String supplierId) {
        return rows.stream().filter(row -> eq(row.getSupplierId(), supplierId)).count();
    }

    @Override
    public long countInboxByStatus(String supplierId, String status) {
        return rows.stream()
                .filter(row -> eq(row.getSupplierId(), supplierId) && eq(row.getStatus(), status))
                .count();
    }

    private static Comparator<InquiryEntity> newestFirst() {
        return Comparator
                .comparing(InquiryEntity::getCreatedAt,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(InquiryEntity::getInquiryId,
                        Comparator.nullsLast(Comparator.naturalOrder()))
                .reversed();
    }

    private static List<InquiryEntity> page(List<InquiryEntity> matched, int limit, int offset) {
        int from = Math.min(Math.max(offset, 0), matched.size());
        int to = Math.min(from + Math.max(limit, 0), matched.size());
        return matched.subList(from, to).stream().map(FakeInquiryMapper::copy).toList();
    }

    private static boolean eq(String left, String right) {
        return left == null ? right == null : left.equals(right);
    }

    private static InquiryEntity copy(InquiryEntity source) {
        InquiryEntity copy = new InquiryEntity();
        copy.setInquiryId(source.getInquiryId());
        copy.setAccountId(source.getAccountId());
        copy.setSupplierId(source.getSupplierId());
        copy.setItemId(source.getItemId());
        copy.setContent(source.getContent());
        copy.setQuantity(source.getQuantity());
        copy.setBudget(source.getBudget());
        copy.setStatus(source.getStatus());
        copy.setRespondedAt(source.getRespondedAt());
        copy.setCreatedAt(source.getCreatedAt());
        return copy;
    }
}
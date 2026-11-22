package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.repository.ProfileAuditDao;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mockito.Mockito;

/**
 * G5a 审计查询用例的仓储替身：{@link ProfileAuditDao} 的内存实现（不连 MySQL，design D10）。
 *
 * <p>只补齐审计的<b>读路径</b>（{@code selectPage} / {@code countByAccountId}）与唯一写路径
 * {@code insert}；排序与 {@code ProfileAuditMapper#selectPage} 的 SQL 口径一致：
 * {@code created_at DESC, audit_id DESC}，再做 LIMIT/OFFSET。</p>
 *
 * <p><b>不提供 UPDATE / DELETE</b>：审计表只增不改（{@code er.md} §3 / §7.3），本替身也不给别的路径
 * 留口子——这样「审计记录不可修改」在应用层用例里同样无法绕过。</p>
 */
public class InMemoryProfileAuditDao extends ProfileAuditDao {

    /** 已写入的审计（按写入顺序；查询时按时间倒序重排）。 */
    public final List<ProfileAudit> audits = new ArrayList<>();

    public InMemoryProfileAuditDao() {
        super(Mockito.mock(SqlSessionFactory.class));
    }

    /** 直接放入一条审计（构造分页夹具用）。 */
    public void seed(ProfileAudit audit) {
        audits.add(audit);
    }

    @Override
    public int insert(ProfileAudit profileAudit) {
        audits.add(profileAudit);
        return 1;
    }

    @Override
    public List<ProfileAudit> selectPage(long accountId, long offset, int limit) {
        List<ProfileAudit> matched = sortedOf(accountId);
        if (offset >= matched.size()) {
            return List.of();
        }
        int from = (int) offset;
        int to = Math.min(from + limit, matched.size());
        return List.copyOf(matched.subList(from, to));
    }

    @Override
    public long countByAccountId(long accountId) {
        return sortedOf(accountId).size();
    }

    /** 该账户的审计按 {@code created_at DESC, audit_id DESC} 排序（与 Mapper SQL 同口径）。 */
    private List<ProfileAudit> sortedOf(long accountId) {
        List<ProfileAudit> matched = new ArrayList<>();
        for (ProfileAudit audit : audits) {
            if (audit.getAccountId() == accountId) {
                matched.add(audit);
            }
        }
        matched.sort(Comparator
                .comparing(ProfileAudit::getCreatedAt,
                        Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(Comparator.comparingLong(ProfileAudit::getAuditId).reversed()));
        return matched;
    }
}
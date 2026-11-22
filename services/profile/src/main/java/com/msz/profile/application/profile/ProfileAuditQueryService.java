package com.msz.profile.application.profile;

import com.msz.common.api.ApiConventions;
import com.msz.common.api.PageResult;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.vo.AuditItemView;
import com.msz.profile.repository.ProfileAuditDao;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * 画像操作审计查询用例（任务 5.2；契约 {@code GET /profile/audit}）。
 *
 * <p><b>只读、只增不改</b>：审计由四权写入点产生（design D5），本用例只查不写，
 * 也不为「查审计」再写一条审计（否则每次查看都让审计表自我膨胀，且与 design D5 的写入点清单不符）。
 * 仓储层 {@link ProfileAuditDao} 只暴露 {@code insert} / {@code selectPage} / {@code countByAccountId}，
 * <b>没有任何 UPDATE / DELETE 路径</b>（{@code er.md} §3 / §7.3；spec「审计记录不可修改」）。</p>
 *
 * <p><b>排序</b>：{@code created_at DESC}，同刻用 {@code audit_id DESC} 稳定（SQL 在
 * {@code ProfileAuditMapper#selectPage}，命中 {@code idx_account_created}）。</p>
 *
 * <p><b>分页夹紧（平台口径）</b>：{@code page} / {@code pageSize} 缺失回落默认值，超过
 * {@link ApiConventions#MAX_PAGE_SIZE} 由平台 {@link PageResult} 构造处夹紧到上限——<b>不报错、
 * 不超量</b>；夹紧<b>先于</b>查库，因此 SQL 的 {@code LIMIT} 拿到的也是夹紧后的值（不会先取 999 条再截断）。</p>
 *
 * <p><b>仅本人可读</b>：目标账户由接入层（{@code X-User-Id} + query {@code accountId} 自检）判定，
 * 越权已在控制器入口得到 {@code 403 + 2002}，本用例不做跨账号比较。</p>
 */
@Service
public class ProfileAuditQueryService {

    /** 审计记录号的 API 前缀（{@code er.md} §6.3「API 输出 {@code aud_} 前缀字符串」）。 */
    static final String AUDIT_ID_PREFIX = "aud_";

    private final ProfileAuditDao profileAuditDao;

    public ProfileAuditQueryService(ProfileAuditDao profileAuditDao) {
        this.profileAuditDao = profileAuditDao;
    }

    /**
     * 分页查询本人审计记录（{@code created_at} 倒序）。
     *
     * @param accountId 本人账户号（由 {@code X-User-Id} 归一，越权已由接入层拒绝）
     * @param page      页码（可空 → 默认 1；&lt;1 夹紧为 1）
     * @param pageSize  每页条数（可空 → 默认 20；&gt;100 夹紧为 100；&lt;1 回落默认）
     * @return 平台统一分页结果（{@code list/total/page/pageSize}）
     */
    public PageResult<AuditItemView> page(long accountId, Integer page, Integer pageSize) {
        // 先经平台类型归一，再据此查库：夹紧必须发生在 LIMIT 之前
        PageResult<AuditItemView> normalized = new PageResult<>(
                List.of(),
                0L,
                page == null ? ApiConventions.DEFAULT_PAGE : page,
                pageSize == null ? ApiConventions.DEFAULT_PAGE_SIZE : pageSize);
        int currentPage = normalized.page();
        int currentSize = normalized.pageSize();
        long offset = (long) (currentPage - 1) * currentSize;

        long total = profileAuditDao.countByAccountId(accountId);
        List<AuditItemView> items = offset >= total
                ? List.of()
                : map(profileAuditDao.selectPage(accountId, offset, currentSize));
        return new PageResult<>(items, total, currentPage, currentSize);
    }

    /** 实体 → 契约视图（{@code audit_id} 加 {@code aud_} 前缀，时间转 ISO-8601 UTC 文本）。 */
    private static List<AuditItemView> map(List<ProfileAudit> audits) {
        List<AuditItemView> views = new ArrayList<>(audits.size());
        for (ProfileAudit audit : audits) {
            if (audit == null) {
                continue;
            }
            views.add(new AuditItemView(
                    AUDIT_ID_PREFIX + audit.getAuditId(),
                    audit.getAction(),
                    audit.getDetail(),
                    ProfileViewAssembler.utcText(audit.getCreatedAt())));
        }
        return List.copyOf(views);
    }
}
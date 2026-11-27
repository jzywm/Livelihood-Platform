package com.msz.prod.application.favorite;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.prod.application.item.ItemIdText;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.FavoriteCreated;
import com.msz.prod.pojo.dto.FavoriteCreateBody;
import com.msz.prod.pojo.entity.FavoriteEntity;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.FavoriteMapper;
import com.msz.prod.repository.ItemMapper;
import java.time.Instant;
import java.util.Objects;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.stereotype.Service;

/**
 * 收藏用例（{@code POST /prod/favorites}，契约 {@code FavoriteResult}）。
 *
 * <p><b>写入路由</b>：{@code created_at} 取本次受理时刻，经
 * {@code MonthlyShardingInterceptor} 按 <b>UTC 月份</b>写入 {@code favorite_YYYYMM}
 * （design D4 / {@code er.md} §5.3）。</p>
 *
 * <p><b>重复收藏（{@code 3007}）</b>：{@code uk_account_target} 只在同月表内生效，故先按
 * 「当月 + 上月」两张热表<b>各一次单表查询</b>做跨月去重（两张表都查、命中即 3007），
 * 不生成跨月 UNION、不做全表扫描；并发下的唯一键冲突同样翻译成 3007。</p>
 *
 * <p><b>对象存在性</b>：{@code ITEM} 按本地 {@code item} 表判定，查无或编号形态非法 →
 * {@code 3006}；{@code SUPPLIER} 不校验存在性（C-09 裁剪后无权威源），{@code name}
 * 存快照（design D6 第 7 条）。</p>
 *
 * <p><b>发号</b>：{@code fav_} 前缀在应用层拼，数值取全局号源（{@code bizTag=favorite}），
 * 跨月不重复（design D11）。</p>
 */
@Service
public class FavoriteFlow {

    private final SqlSessionFactory sessionFactory;

    private final IdGenerator idGenerator;

    /**
     * @param sessionFactory 6 表共享的 MyBatis 工厂
     * @param idGenerator    公共发号端口（生产 Bean 为 {@code infrastructure/idgen/ProdIdGenerator}）
     */
    public FavoriteFlow(SqlSessionFactory sessionFactory, IdGenerator idGenerator) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
        this.idGenerator = Objects.requireNonNull(idGenerator, "idGenerator");
    }

    /**
     * 收藏受理（{@code createdAt} 取当前时刻）。
     *
     * @param accountId ACC 账户号（分表键之一，来自 {@code X-User-Id}）
     * @param body      请求体
     * @return {@code favoriteId}（{@code fav_} 前缀）等结果字段
     * @throws ProdBusinessException {@code 1002/1003} 参数、{@code 3006} 商品不存在、{@code 3007} 重复收藏
     */
    public FavoriteCreated create(long accountId, FavoriteCreateBody body) {
        return create(accountId, body, Instant.now());
    }

    /**
     * 收藏受理（可注入受理时刻，供 UTC 月边界测试使用）。
     *
     * @param accountId ACC 账户号
     * @param body      请求体
     * @param now       受理时刻（UTC 归月依据）
     * @return 收藏结果
     */
    public FavoriteCreated create(long accountId, FavoriteCreateBody body, Instant now) {
        if (body == null) {
            throw new ProdBusinessException(ErrorCode.PARAM_FORMAT, "请求体为空");
        }
        String targetType = FavoriteRules.requireTargetType(body.targetType());
        String targetId = FavoriteRules.requireTargetId(body.targetId());
        Instant createdAt = Objects.requireNonNull(now, "now");
        FavoriteRules.MonthWindow months = FavoriteRules.hotMonths(createdAt);

        try (SqlSession session = sessionFactory.openSession()) {
            String name = resolveNameSnapshot(session, targetType, targetId);
            FavoriteMapper mapper = session.getMapper(FavoriteMapper.class);

            // 跨月去重：当月、上月各一次单表查询，两张都查（不做 UNION / 全表扫描）。
            FavoriteEntity sameMonth = mapper.selectByAccountAndTarget(
                    accountId, targetType, targetId, months.currentMonthStart());
            FavoriteEntity previousMonth = mapper.selectByAccountAndTarget(
                    accountId, targetType, targetId, months.previousMonthStart());
            if (sameMonth != null || previousMonth != null) {
                throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                        "重复收藏（同月或上月已存在同一对象）：" + targetType + "/" + targetId);
            }

            String favoriteId = FavoriteRules.PREFIX + idGenerator.nextId(FavoriteRules.BIZ_TAG);
            int affected;
            try {
                affected = mapper.insert(favoriteId, accountId, targetType, targetId, name, createdAt);
            } catch (PersistenceException e) {
                // 并发下唯一键 uk_account_target 仍可能先被另一请求占用：同样翻 3007，不落 500。
                if (isDuplicateKey(e)) {
                    throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                            "重复收藏（唯一键冲突）：" + targetType + "/" + targetId);
                }
                throw e;
            }
            if (affected != 1) {
                throw new ProdBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                        "重复收藏（唯一键拒绝写入）：" + targetType + "/" + targetId);
            }
            session.commit();
            return new FavoriteCreated(favoriteId, targetType, targetId, name, createdAt);
        }
    }

    /** {@code ITEM} 查本地商品表取名称快照并判存在；{@code SUPPLIER} 不查表。 */
    private static String resolveNameSnapshot(SqlSession session, String targetType, String targetId) {
        if (FavoriteRules.TARGET_SUPPLIER.equals(targetType)) {
            return FavoriteRules.fitName(FavoriteRules.supplierNameSnapshot(targetId));
        }
        long itemId = ItemIdText.parse(targetId);
        ItemEntity item = session.getMapper(ItemMapper.class).selectById(itemId);
        if (item == null) {
            throw new ProdBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                    "收藏商品不存在：" + targetId);
        }
        return FavoriteRules.fitName(item.getName());
    }

    /** 唯一键冲突识别：SQLState 23000 / {@code Duplicate entry} / 索引名三选一。 */
    private static boolean isDuplicateKey(Throwable failure) {
        for (Throwable current = failure; current != null; current = current.getCause()) {
            if (current instanceof java.sql.SQLIntegrityConstraintViolationException) {
                return true;
            }
            String message = current.getMessage();
            if (message != null) {
                String upper = message.toUpperCase(java.util.Locale.ROOT);
                if (upper.contains("DUPLICATE ENTRY") || upper.contains("UK_ACCOUNT_TARGET")
                        || upper.contains("SQLSTATE 23000")) {
                    return true;
                }
            }
            if (current.getCause() == current) {
                break;
            }
        }
        return false;
    }
}
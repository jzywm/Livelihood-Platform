package com.msz.prod.application.favorite;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import com.msz.common.api.ErrorCode;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.dto.FavoriteCreateBody;
import com.msz.prod.pojo.entity.FavoriteEntity;
import com.msz.prod.repository.FavoriteMapper;
import com.msz.prod.support.FakeFavoriteMapper;
import com.msz.prod.support.FakeIdGenerator;
import com.msz.prod.support.FakeInquiryMapper;
import com.msz.prod.support.FakeItemMapper;
import com.msz.prod.support.FakeSessionFactory;
import com.msz.prod.support.FakeSupplierBindingMapper;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 收藏写入的<b>「0 行 / 无文案」异常识别</b>（{@link FavoriteFlow}）。
 *
 * <p>{@code FavoriteFlowConflictTest} 覆盖了「唯一键冲突 → 3007」与「其它持久化异常原样上抛」，
 * 本类补两条它没走到的分支：</p>
 * <ul>
 *   <li>插入返回 {@code 0} 行（不是异常，而是条件写入被拒）⇒ 同样是 {@code 3007}，
 *       不能把「没写进去」报成成功；</li>
 *   <li>异常文案为 {@code null} ⇒ 识别逻辑必须安全跳过文案判断（不能 NPE），
 *       非唯一键故障仍原样上抛；</li>
 *   <li>只有 {@code SQLSTATE 23000}（既没有 {@code Duplicate entry} 也没有索引名）⇒ 仍识别为唯一键冲突。</li>
 * </ul>
 */
class FavoriteFlowInsertGuardTest {

    private static final Instant NOW = Instant.parse("2026-11-20T10:00:00Z");

    private static final FavoriteCreateBody BODY = new FavoriteCreateBody("ITEM", "item_9401");

    @Test
    @DisplayName("insert 返回 0 行（条件写入被拒）→ 3007，不落库")
    void zeroAffectedRowsMapsTo3007() {
        FavoriteFlow flow = flowWith(new StubFavoriteMapper(0, null));

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(failure.getMessage()).contains("唯一键拒绝写入").contains("ITEM/item_9401");
    }

    @Test
    @DisplayName("异常文案为 null：安全跳过文案判断（不 NPE），非唯一键故障原样上抛")
    void nullMessageIsToleratedAndRethrown() {
        PersistenceException broken = new PersistenceException((String) null);
        FavoriteFlow flow = flowWith(new StubFavoriteMapper(-1, broken));

        PersistenceException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), PersistenceException.class);

        assertThat(failure).isSameAs(broken);
    }

    @Test
    @DisplayName("只有 SQLSTATE 23000 文案：仍按唯一键冲突翻 3007")
    void sqlStateOnlyMessageMapsTo3007() {
        FavoriteFlow flow = flowWith(new StubFavoriteMapper(-1, new PersistenceException("SQLSTATE 23000")));

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(failure.getMessage()).contains("唯一键冲突");
    }

    private static FavoriteFlow flowWith(FavoriteMapper mapper) {
        FakeItemMapper items = new FakeItemMapper();
        items.add(9401L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED", "2026-11-20T09:00:00Z");
        SqlSessionFactory sessionFactory = FakeSessionFactory.of(
                items, new FakeSupplierBindingMapper(), mapper, new FakeInquiryMapper());
        return new FavoriteFlow(sessionFactory, new FakeIdGenerator());
    }

    /**
     * 收藏 Mapper 替身：读路径全部委托内存假件（无重复行），写路径按参数返回 0 行或抛指定异常。
     *
     * <p>{@code insertResult >= 0} 时直接返回该行数；为负时抛 {@code failure}。</p>
     */
    private static final class StubFavoriteMapper implements FavoriteMapper {

        private final FakeFavoriteMapper delegate = new FakeFavoriteMapper();

        private final int insertResult;

        private final PersistenceException failure;

        private StubFavoriteMapper(int insertResult, PersistenceException failure) {
            this.insertResult = insertResult;
            this.failure = failure;
        }

        @Override
        public int insert(String favoriteId, long accountId, String targetType, String targetId,
                          String name, Instant createdAt) {
            if (failure != null) {
                throw failure;
            }
            return insertResult;
        }

        @Override
        public FavoriteEntity selectByAccountAndTarget(long accountId, String targetType,
                                                       String targetId, Instant createdAt) {
            return delegate.selectByAccountAndTarget(accountId, targetType, targetId, createdAt);
        }

        @Override
        public List<FavoriteEntity> selectByAccount(long accountId, Instant createdAt, int limit,
                                                    int offset) {
            return delegate.selectByAccount(accountId, createdAt, limit, offset);
        }

        @Override
        public long countByAccount(long accountId, Instant createdAt) {
            return delegate.countByAccount(accountId, createdAt);
        }

        @Override
        public List<FavoriteEntity> selectByAccountAndType(long accountId, String targetType,
                                                           Instant createdAt, int limit, int offset) {
            return delegate.selectByAccountAndType(accountId, targetType, createdAt, limit, offset);
        }

        @Override
        public long countByAccountAndType(long accountId, String targetType, Instant createdAt) {
            return delegate.countByAccountAndType(accountId, targetType, createdAt);
        }
    }
}
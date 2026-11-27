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
import java.sql.SQLIntegrityConstraintViolationException;
import java.time.Instant;
import java.util.List;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 收藏写入的<b>并发唯一键冲突</b>翻译（{@code uk_account_target}）与异常识别边界。
 *
 * <p><b>为什么这段必须有测试</b>：跨月去重做了「当月 + 上月各一次查询」，但两个并发请求
 * 可能同时通过查询、由数据库唯一键兜底。此时若不把 {@code PersistenceException} 翻成
 * {@code 3007}，客户端会看到 {@code 500}，而契约要求「重复收藏 = 3007」。识别逻辑还必须
 * <b>只吞唯一键冲突</b>，其它持久化异常原样上抛（不能把磁盘/连接故障也报成「重复收藏」）。</p>
 *
 * <p>本类用「注入会抛异常的 Mapper 替身」构造该路径，与生产路径
 * {@code session.getMapper(FavoriteMapper.class)} 同形；不连数据库。</p>
 */
class FavoriteFlowConflictTest {

    private static final Instant NOW = Instant.parse("2026-11-20T10:00:00Z");

    private static final FavoriteCreateBody BODY = new FavoriteCreateBody("ITEM", "item_9401");

    @Test
    @DisplayName("唯一键冲突（Duplicate entry 文案）翻成 3007，不落 500")
    void duplicateEntryMessageMapsTo3007() {
        FavoriteFlow flow = flowWith(new PersistenceException(
                "### Error updating database. Cause: java.sql.SQLException: "
                        + "Duplicate entry '100001-ITEM-item_9401' for key 'uk_account_target'"));

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
        assertThat(failure.getMessage()).contains("唯一键冲突").contains("ITEM/item_9401");
    }

    @Test
    @DisplayName("唯一键冲突（SQLIntegrityConstraintViolationException 类型）同样翻成 3007")
    void integrityViolationTypeMapsTo3007() {
        FavoriteFlow flow = flowWith(new PersistenceException(
                new SQLIntegrityConstraintViolationException("constraint failed")));

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
    }

    @Test
    @DisplayName("冲突信息只在 cause 层（外层无文案）时，仍沿 cause 链识别出 3007")
    void duplicateDetectedThroughCauseChain() {
        PersistenceException wrapped = new PersistenceException(
                new IllegalStateException("SQLSTATE 23000 conflict on uk_account_target"));

        FavoriteFlow flow = flowWith(wrapped);

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.STATUS_NOT_ALLOWED);
    }

    @Test
    @DisplayName("非唯一键的持久化异常原样上抛（不把连接/磁盘故障报成重复收藏）")
    void otherPersistenceFailuresAreRethrown() {
        PersistenceException broken = new PersistenceException(
                "### Error updating database. Cause: java.net.SocketTimeoutException: read timed out");

        FavoriteFlow flow = flowWith(broken);

        PersistenceException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), PersistenceException.class);

        assertThat(failure).isSameAs(broken);
    }

    @Test
    @DisplayName("cause 链自指（getCause() == this）不会死循环，按「非唯一键」上抛")
    void selfCausedThrowableTerminates() {
        PersistenceException broken = new PersistenceException(new SelfCausedException("无关的持久化故障"));

        FavoriteFlow flow = flowWith(broken);

        PersistenceException failure = catchThrowableOfType(
                () -> flow.create(100001L, BODY, NOW), PersistenceException.class);

        assertThat(failure).isSameAs(broken);
    }

    @Test
    @DisplayName("请求体为 null：按 1002 拒绝，不做任何查库与发号")
    void nullBodyIsRejected() {
        FakeIdGenerator idGenerator = new FakeIdGenerator();
        FavoriteFlow flow = new FavoriteFlow(sessionFactoryWith(new PersistenceException("unused")),
                idGenerator);

        ProdBusinessException failure = catchThrowableOfType(
                () -> flow.create(100001L, null, NOW), ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(failure.getMessage()).contains("请求体为空");
        assertThat(idGenerator.tags()).isEmpty();
    }

    private static FavoriteFlow flowWith(PersistenceException insertFailure) {
        return new FavoriteFlow(sessionFactoryWith(insertFailure), new FakeIdGenerator());
    }

    private static SqlSessionFactory sessionFactoryWith(PersistenceException insertFailure) {
        FakeItemMapper items = new FakeItemMapper();
        items.add(9401L, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED", "2026-11-20T09:00:00Z");
        return FakeSessionFactory.of(items, new FakeSupplierBindingMapper(),
                new FailingFavoriteMapper(insertFailure), new FakeInquiryMapper());
    }

    /**
     * 收藏月表替身：读路径全部走内存假件（无冲突行），只在 {@code insert} 抛出指定异常，
     * 用于复现「并发请求同时通过去重查询、由数据库唯一键兜底」的时刻。
     */
    private static final class FailingFavoriteMapper implements FavoriteMapper {

        private final FakeFavoriteMapper delegate = new FakeFavoriteMapper();

        private final PersistenceException insertFailure;

        private FailingFavoriteMapper(PersistenceException insertFailure) {
            this.insertFailure = insertFailure;
        }

        @Override
        public int insert(String favoriteId, long accountId, String targetType, String targetId,
                          String name, Instant createdAt) {
            throw insertFailure;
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

    /** 只用于覆盖「cause 链自指」的防御分支：{@link Throwable#getCause()} 返回自身。 */
    private static final class SelfCausedException extends RuntimeException {

        private static final long serialVersionUID = 1L;

        private SelfCausedException(String message) {
            super(message);
        }

        @Override
        public synchronized Throwable getCause() {
            return this;
        }
    }
}
package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.repository.ProfileAuthDao;
import java.util.LinkedHashMap;
import java.util.Map;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mockito.Mockito;

/**
 * 任务 2.3 用例的授权读替身：{@link ProfileAuthDao} 的内存实现（不连 MySQL）。
 *
 * <p>只实现 {@link #selectByAccountAndSource}（行为事件写入口唯一需要的授权读），其余写路径保持
 * 真实基类行为——本组用例不切授权，切授权属 G5a（{@code InMemoryProfileAuthDao} 覆盖）。</p>
 */
public class InMemoryBehaviorAuthDao extends ProfileAuthDao {

    /** 账户 → (来源 → 授权行)。 */
    private final Map<Long, Map<String, ProfileAuth>> auths = new LinkedHashMap<>();

    public InMemoryBehaviorAuthDao() {
        super(Mockito.mock(SqlSessionFactory.class));
    }

    @Override
    public ProfileAuth selectByAccountAndSource(long accountId, String sourceType) {
        Map<String, ProfileAuth> bySource = auths.get(accountId);
        return bySource == null ? null : bySource.get(sourceType);
    }

    /** 放入一行授权（同账户 × 来源覆盖旧值）。 */
    public void seed(long accountId, String sourceType, boolean authorized) {
        ProfileAuth auth = new ProfileAuth();
        auth.setAuthId(Math.abs((accountId + "|" + sourceType).hashCode()) + 1L);
        auth.setAccountId(accountId);
        auth.setSourceType(sourceType);
        auth.setAuthorized(authorized);
        auths.computeIfAbsent(accountId, key -> new LinkedHashMap<>()).put(sourceType, auth);
    }
}
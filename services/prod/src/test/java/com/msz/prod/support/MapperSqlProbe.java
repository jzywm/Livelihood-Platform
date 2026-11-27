package com.msz.prod.support;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.sharding.MonthlyShardingInterceptor;
import com.msz.prod.repository.FavoriteMapper;
import com.msz.prod.repository.InquiryMapper;
import com.msz.prod.repository.ItemMapper;
import java.util.List;
import org.apache.ibatis.executor.statement.StatementHandler;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.MappedStatement;
import org.apache.ibatis.plugin.Invocation;
import org.apache.ibatis.session.Configuration;

/**
 * Mapper 注解 SQL 的抓取与路由替身（不连数据库）：从 MyBatis {@link Configuration} 里取出
 * <b>生产注解 SQL</b>，再交给生产的 {@link MonthlyShardingInterceptor} 走一遍改写。
 *
 * <p>用途：{@code UT-B06} / {@code UT-B09} / {@code IT-09} 要求断言「抓取的 SQL 不含 UNION、
 * 每次只落一张月表」。本类不执行 SQL，只回答「这条语句长什么样、会被改写成哪张月表」，
 * 与真实运行期的 {@code BoundSql} 同形（{@link #route} 用真实拦截器 + {@link BoundSql}）。</p>
 */
public final class MapperSqlProbe {

    private final Configuration configuration = new Configuration();

    private final MonthlyShardingInterceptor interceptor;

    /** 注册三个 Mapper 并取生产装配的月表拦截器。 */
    public MapperSqlProbe() {
        configuration.addMapper(ItemMapper.class);
        configuration.addMapper(FavoriteMapper.class);
        configuration.addMapper(InquiryMapper.class);
        this.interceptor = new com.msz.prod.config.ShardingConfiguration()
                .monthlyShardingInterceptor();
    }

    /**
     * 注解 SQL 原文（未路由）。
     *
     * @param mapper Mapper 接口
     * @param method 方法名
     * @param params 参数对象（{}@code @Param} 方法用 Map，单实参方法用实体）
     * @return 注解 SQL
     */
    public String sql(Class<?> mapper, String method, Object params) {
        MappedStatement statement = configuration.getMappedStatement(
                mapper.getName() + "." + method);
        return statement.getBoundSql(params).getSql();
    }

    /**
     * 注解 SQL 经生产月表拦截器改写后的 SQL。
     *
     * @param mapper Mapper 接口
     * @param method 方法名
     * @param params 参数对象（含 {@code createdAt} 分表键）
     * @return 路由后的 SQL（非 favorite 表原样返回）
     */
    public String routed(Class<?> mapper, String method, Object params) {
        return route(sql(mapper, method, params), params);
    }

    /**
     * 任意 SQL 经生产月表拦截器改写。
     *
     * @param sql    待改写 SQL
     * @param params 参数对象（含 {@code createdAt}）
     * @return 改写后的 SQL
     */
    public String route(String sql, Object params) {
        BoundSql boundSql = new BoundSql(configuration, sql, List.of(), params);
        StatementHandler handler = mock(StatementHandler.class);
        when(handler.getBoundSql()).thenReturn(boundSql);
        Invocation invocation = mock(Invocation.class);
        when(invocation.getTarget()).thenReturn(handler);
        try {
            interceptor.intercept(invocation);
        } catch (Throwable failure) {
            throw new IllegalStateException("月表拦截器执行失败", failure);
        }
        return boundSql.getSql();
    }
}